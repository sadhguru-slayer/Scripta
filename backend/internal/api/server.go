package api

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"strings"

	"github.com/coder/websocket"

	"scripta/backend/internal/hub"
	"scripta/backend/internal/store"
)

type Server struct {
	hub         *hub.Hub
	store       *store.Store
	log         *slog.Logger
	authLimiter *rateLimiter
}

func NewServer(h *hub.Hub, st *store.Store, log *slog.Logger) http.Handler {
	s := &Server{
		hub:         h,
		store:       st,
		log:         log,
		authLimiter: newRateLimiter(authRateMax, authRateWindow),
	}
	mux := http.NewServeMux()
	// Public routes
	mux.HandleFunc("GET /api/health", s.handleHealth)
	mux.HandleFunc("GET /api/network-info", s.handleNetworkInfo)
	mux.HandleFunc("POST /api/pair/join", s.handlePairJoin)
	mux.HandleFunc("GET /ws", s.handleWS)

	// Auth routes
	mux.HandleFunc("POST /api/auth/register", s.handleRegister)
	mux.HandleFunc("POST /api/auth/login", s.handleLogin)
	mux.HandleFunc("POST /api/auth/logout", s.handleLogout)
	mux.HandleFunc("POST /api/auth/logout-others", s.requireAuth(s.handleLogoutOthers))
	mux.HandleFunc("GET /api/auth/me", s.handleMe)
	mux.HandleFunc("PATCH /api/auth/profile", s.requireAuth(s.handleUpdateProfile))
	mux.HandleFunc("POST /api/auth/password", s.requireAuth(s.handleChangePassword))
	mux.HandleFunc("GET /api/auth/sessions", s.requireAuth(s.handleListSessions))
	mux.HandleFunc("DELETE /api/auth/sessions/{id}", s.requireAuth(s.handleDeleteSession))

	// Authenticated workspace & pairing control routes
	mux.HandleFunc("GET /api/workspace/stats", s.requireAuth(s.handleWorkspaceStats))
	mux.HandleFunc("GET /api/backup", s.requireAuth(s.handleBackupExport))
	mux.HandleFunc("POST /api/pair/create", s.requireAuth(s.handlePairCreate))
	mux.HandleFunc("POST /api/sessions/{sessionId}/devices/{deviceId}/approve", s.requireAuth(s.handleApproveDevice))
	mux.HandleFunc("POST /api/sessions/{sessionId}/devices/{deviceId}/kick", s.requireAuth(s.handleKickDevice))
	mux.HandleFunc("GET /api/notebooks", s.requireAuth(s.handleListNotebooks))
	mux.HandleFunc("POST /api/notebooks", s.requireAuth(s.handleCreateNotebook))
	mux.HandleFunc("PATCH /api/notebooks/{id}", s.requireAuth(s.handleRenameNotebook))
	mux.HandleFunc("DELETE /api/notebooks/{id}", s.requireAuth(s.handleDeleteNotebook))
	mux.HandleFunc("POST /api/notebooks/{id}/pages", s.requireAuth(s.handleCreatePage))
	mux.HandleFunc("GET /api/pages/{id}", s.requireAuth(s.handleGetPage))
	mux.HandleFunc("PUT /api/pages/{id}", s.requireAuth(s.handleSavePage))
	mux.HandleFunc("PATCH /api/pages/{id}", s.requireAuth(s.handleRenamePage))
	mux.HandleFunc("DELETE /api/pages/{id}", s.requireAuth(s.handleDeletePage))
	return mux
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	if s.store == nil {
		writeJSON(w, http.StatusOK, map[string]any{"status": "ok", "db": "unavailable"})
		return
	}
	stats, err := s.store.Stats()
	if err != nil {
		writeJSON(w, http.StatusOK, map[string]any{"status": "ok", "db": "error"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"status":    "ok",
		"db":        "ok",
		"notebooks": stats.Notebooks,
		"pages":     stats.Pages,
		"elements":  stats.Elements,
	})
}

func (s *Server) handleWorkspaceStats(w http.ResponseWriter, r *http.Request) {
	if s.store == nil {
		writeError(w, http.StatusServiceUnavailable, "database unavailable")
		return
	}
	u, _ := authUserFromContext(r.Context())
	stats, err := s.store.StatsForUser(u.ID)
	if err != nil {
		s.log.Error("workspace stats failed", "err", err)
		writeError(w, http.StatusInternalServerError, "failed to load stats")
		return
	}
	writeJSON(w, http.StatusOK, stats)
}

func (s *Server) handleBackupExport(w http.ResponseWriter, r *http.Request) {
	if s.store == nil {
		writeError(w, http.StatusServiceUnavailable, "database unavailable")
		return
	}
	u, _ := authUserFromContext(r.Context())
	bundle, err := s.store.ExportAllForUser(u.ID)
	if err != nil {
		s.log.Error("backup export failed", "err", err)
		writeError(w, http.StatusInternalServerError, "failed to export backup")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Content-Disposition", `attachment; filename="scripta-backup.json"`)
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(bundle)
}

func (s *Server) handleNetworkInfo(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"lanIp": detectLanIP()})
}

func (s *Server) handlePairCreate(w http.ResponseWriter, _ *http.Request) {
	res, err := s.hub.CreateSession()
	if err != nil {
		s.log.Error("failed to create session", "err", err)
		writeError(w, http.StatusInternalServerError, "could not create pairing session")
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handlePairJoin(w http.ResponseWriter, r *http.Request) {
	var body struct {
		PairCode    string  `json:"pairCode"`
		AspectRatio float64 `json:"aspectRatio"`
		QrSecret    string  `json:"qrSecret"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}

	code := strings.ToUpper(strings.TrimSpace(body.PairCode))
	res, err := s.hub.JoinSessionWithSecret(code, body.AspectRatio, strings.TrimSpace(body.QrSecret))
	if err != nil {
		switch {
		case errors.Is(err, hub.ErrInvalidCode):
			writeError(w, http.StatusNotFound, err.Error())
		case errors.Is(err, hub.ErrCodeClaimed):
			writeError(w, http.StatusConflict, err.Error())
		default:
			writeError(w, http.StatusInternalServerError, "join failed")
		}
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleWS(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	sessionID := q.Get("sessionId")
	role := hub.Role(q.Get("role"))
	token := q.Get("token")
	deviceID := q.Get("deviceId")
	deviceName := q.Get("deviceName")

	if sessionID == "" || token == "" || (role != hub.RoleDesktop && role != hub.RoleMobile) {
		writeError(w, http.StatusBadRequest, "missing sessionId, role, or token")
		return
	}

	// Note: In production, restrict OriginPatterns to configured domain.
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		InsecureSkipVerify: true,
	})
	if err != nil {
		s.log.Warn("ws accept failed", "err", err)
		return
	}

	if err := s.hub.ServeWSWithDevice(r.Context(), sessionID, role, token, deviceID, deviceName, conn); err != nil {
		if errors.Is(err, hub.ErrSessionGone) || errors.Is(err, hub.ErrUnauthorized) {
			_ = conn.Close(websocket.StatusPolicyViolation, err.Error())
		} else {
			_ = conn.Close(websocket.StatusInternalError, "session closed")
		}
	}
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func detectLanIP() string {
	conn, err := net.Dial("udp", "8.8.8.8:80")
	if err != nil {
		return "localhost"
	}
	defer conn.Close()
	addr, ok := conn.LocalAddr().(*net.UDPAddr)
	if !ok {
		return "localhost"
	}
	return addr.IP.String()
}

func (s *Server) handleApproveDevice(w http.ResponseWriter, r *http.Request) {
	sessionID := r.PathValue("sessionId")
	deviceID := r.PathValue("deviceId")
	var body struct {
		Allow bool `json:"allow"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	if !s.hub.ApproveDevice(sessionID, deviceID, body.Allow) {
		writeError(w, http.StatusNotFound, "device or session not found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleKickDevice(w http.ResponseWriter, r *http.Request) {
	sessionID := r.PathValue("sessionId")
	deviceID := r.PathValue("deviceId")
	if !s.hub.KickDevice(sessionID, deviceID) {
		writeError(w, http.StatusNotFound, "device or session not found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleListNotebooks(w http.ResponseWriter, r *http.Request) {
	if s.store == nil {
		writeError(w, http.StatusServiceUnavailable, "database unavailable")
		return
	}
	u, _ := authUserFromContext(r.Context())
	nbs, err := s.store.ListNotebooksForUser(u.ID)
	if err != nil {
		s.log.Error("list notebooks failed", "err", err)
		writeError(w, http.StatusInternalServerError, "failed to list notebooks")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"notebooks": nbs})
}

func (s *Server) handleCreateNotebook(w http.ResponseWriter, r *http.Request) {
	if s.store == nil {
		writeError(w, http.StatusServiceUnavailable, "database unavailable")
		return
	}
	u, _ := authUserFromContext(r.Context())
	var body struct {
		Title string `json:"title"`
		Color string `json:"color"`
	}
	_ = json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&body)
	nb, err := s.store.CreateNotebookForUser(u.ID, strings.TrimSpace(body.Title), strings.TrimSpace(body.Color))
	if err != nil {
		s.log.Error("create notebook failed", "err", err)
		writeError(w, http.StatusInternalServerError, "failed to create notebook")
		return
	}
	writeJSON(w, http.StatusCreated, nb)
}

func (s *Server) handleRenameNotebook(w http.ResponseWriter, r *http.Request) {
	if s.store == nil {
		writeError(w, http.StatusServiceUnavailable, "database unavailable")
		return
	}
	u, _ := authUserFromContext(r.Context())
	var body struct {
		Title *string `json:"title"`
		Color *string `json:"color"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json")
		return
	}
	var titlePtr, colorPtr *string
	if body.Title != nil {
		trimmed := strings.TrimSpace(*body.Title)
		if trimmed == "" {
			writeError(w, http.StatusBadRequest, "title cannot be empty")
			return
		}
		titlePtr = &trimmed
	}
	if body.Color != nil {
		trimmed := strings.TrimSpace(*body.Color)
		if trimmed != "" {
			colorPtr = &trimmed
		}
	}
	if titlePtr == nil && colorPtr == nil {
		writeError(w, http.StatusBadRequest, "no fields to update")
		return
	}
	err := s.store.UpdateNotebookMetaForUser(u.ID, r.PathValue("id"), titlePtr, colorPtr)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "notebook not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to update notebook")
		return
	}
	resp := map[string]any{"ok": true}
	if titlePtr != nil {
		resp["title"] = *titlePtr
	}
	if colorPtr != nil {
		resp["color"] = *colorPtr
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleDeleteNotebook(w http.ResponseWriter, r *http.Request) {
	if s.store == nil {
		writeError(w, http.StatusServiceUnavailable, "database unavailable")
		return
	}
	u, _ := authUserFromContext(r.Context())
	err := s.store.DeleteNotebookForUser(u.ID, r.PathValue("id"))
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "notebook not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to delete notebook")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleCreatePage(w http.ResponseWriter, r *http.Request) {
	if s.store == nil {
		writeError(w, http.StatusServiceUnavailable, "database unavailable")
		return
	}
	u, _ := authUserFromContext(r.Context())
	var body struct {
		Title        string            `json:"title"`
		BgType       string            `json:"bgType"`
		Camera       json.RawMessage   `json:"camera"`
		Elements     []json.RawMessage `json:"elements"`
		ThumbnailSVG string            `json:"thumbnailSvg"`
	}
	_ = json.NewDecoder(http.MaxBytesReader(w, r.Body, 32*1024*1024)).Decode(&body)
	pg, err := s.store.CreatePageWithContentForUser(
		u.ID,
		r.PathValue("id"),
		strings.TrimSpace(body.Title),
		strings.TrimSpace(body.BgType),
		body.Camera,
		body.Elements,
		body.ThumbnailSVG,
	)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "notebook not found")
		return
	}
	if err != nil {
		s.log.Error("create page failed", "err", err)
		writeError(w, http.StatusInternalServerError, "failed to create page")
		return
	}
	writeJSON(w, http.StatusCreated, pg)
}

func (s *Server) handleGetPage(w http.ResponseWriter, r *http.Request) {
	if s.store == nil {
		writeError(w, http.StatusServiceUnavailable, "database unavailable")
		return
	}
	u, _ := authUserFromContext(r.Context())
	pg, err := s.store.GetPageForUser(u.ID, r.PathValue("id"))
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "page not found")
		return
	}
	if err != nil {
		s.log.Error("get page failed", "err", err)
		writeError(w, http.StatusInternalServerError, "failed to load page")
		return
	}
	writeJSON(w, http.StatusOK, pg)
}

func (s *Server) handleRenamePage(w http.ResponseWriter, r *http.Request) {
	if s.store == nil {
		writeError(w, http.StatusServiceUnavailable, "database unavailable")
		return
	}
	u, _ := authUserFromContext(r.Context())
	var body struct {
		Title        *string         `json:"title"`
		BgType       *string         `json:"bgType"`
		Camera       json.RawMessage `json:"camera"`
		Pinned       *bool           `json:"pinned"`
		ThumbnailSVG *string         `json:"thumbnailSvg"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2*1024*1024)).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json")
		return
	}
	var upd store.PageMetaUpdate
	if body.Title != nil {
		trimmed := strings.TrimSpace(*body.Title)
		if trimmed == "" {
			writeError(w, http.StatusBadRequest, "title cannot be empty")
			return
		}
		upd.Title = &trimmed
	}
	if body.BgType != nil {
		trimmed := strings.TrimSpace(*body.BgType)
		if trimmed != "" {
			upd.BgType = &trimmed
		}
	}
	if len(body.Camera) > 0 {
		upd.Camera = body.Camera
	}
	upd.Pinned = body.Pinned
	upd.ThumbnailSVG = body.ThumbnailSVG

	err := s.store.UpdatePageMetaForUser(u.ID, r.PathValue("id"), upd)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "page not found")
		return
	}
	if err != nil {
		s.log.Error("update page meta failed", "err", err)
		writeError(w, http.StatusInternalServerError, "failed to update page")
		return
	}
	resp := map[string]any{"ok": true}
	if upd.Title != nil {
		resp["title"] = *upd.Title
	}
	if upd.Pinned != nil {
		resp["pinned"] = *upd.Pinned
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleSavePage(w http.ResponseWriter, r *http.Request) {
	if s.store == nil {
		writeError(w, http.StatusServiceUnavailable, "database unavailable")
		return
	}
	u, _ := authUserFromContext(r.Context())
	var body struct {
		Title        string            `json:"title"`
		BgType       string            `json:"bgType"`
		Camera       json.RawMessage   `json:"camera"`
		Elements     []json.RawMessage `json:"elements"`
		ThumbnailSVG *string           `json:"thumbnailSvg"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32*1024*1024)).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid page payload")
		return
	}
	err := s.store.SavePageForUser(u.ID, r.PathValue("id"), strings.TrimSpace(body.Title), body.BgType, body.Camera, body.Elements, body.ThumbnailSVG)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "page not found")
		return
	}
	if err != nil {
		s.log.Error("save page failed", "err", err)
		writeError(w, http.StatusInternalServerError, "failed to save page")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleDeletePage(w http.ResponseWriter, r *http.Request) {
	if s.store == nil {
		writeError(w, http.StatusServiceUnavailable, "database unavailable")
		return
	}
	u, _ := authUserFromContext(r.Context())
	err := s.store.DeletePageForUser(u.ID, r.PathValue("id"))
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "page not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to delete page")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
