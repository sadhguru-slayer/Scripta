package api

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"scripta/backend/internal/store"
)

const (
	sessionCookieName = "scripta_session"
	sessionTTL        = 30 * 24 * time.Hour
	authRateMax       = 15
	authRateWindow    = 5 * time.Minute
	minPasswordLen    = 6
)

type ctxKey string

const (
	ctxUserKey    ctxKey = "auth_user"
	ctxSessionKey ctxKey = "auth_session"
)

type authPayload struct {
	User     store.User      `json:"user"`
	Settings json.RawMessage `json:"settings"`
}

func makeAuthPayload(u store.User) authPayload {
	settings := u.Settings
	if len(settings) == 0 || string(settings) == "null" {
		settings = json.RawMessage("{}")
	}
	return authPayload{
		User:     u,
		Settings: settings,
	}
}

func isSecureRequest(r *http.Request) bool {
	if r.TLS != nil {
		return true
	}
	return strings.EqualFold(strings.TrimSpace(r.Header.Get("X-Forwarded-Proto")), "https")
}

func setSessionCookie(w http.ResponseWriter, r *http.Request, rawToken string) {
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookieName,
		Value:    rawToken,
		Path:     "/",
		MaxAge:   int(sessionTTL.Seconds()),
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   isSecureRequest(r),
	})
}

func clearSessionCookie(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookieName,
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   isSecureRequest(r),
	})
}

func readSessionToken(r *http.Request) string {
	c, err := r.Cookie(sessionCookieName)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(c.Value)
}

func authUserFromContext(ctx context.Context) (store.User, bool) {
	u, ok := ctx.Value(ctxUserKey).(store.User)
	return u, ok
}

func authSessionFromContext(ctx context.Context) (store.SessionInfo, bool) {
	sess, ok := ctx.Value(ctxSessionKey).(store.SessionInfo)
	return sess, ok
}

func allowRegistration() bool {
	v := strings.ToLower(strings.TrimSpace(os.Getenv("ALLOW_REGISTRATION")))
	return v != "false" && v != "0"
}

func clientIP(r *http.Request) string {
	if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
		if idx := strings.IndexByte(xff, ','); idx >= 0 {
			return strings.TrimSpace(xff[:idx])
		}
		return strings.TrimSpace(xff)
	}
	if xri := strings.TrimSpace(r.Header.Get("X-Real-IP")); xri != "" {
		return xri
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

type rateLimiter struct {
	mu      sync.Mutex
	max     int
	window  time.Duration
	entries map[string][]time.Time
}

func newRateLimiter(max int, window time.Duration) *rateLimiter {
	return &rateLimiter{
		max:     max,
		window:  window,
		entries: make(map[string][]time.Time),
	}
}

func (rl *rateLimiter) allow(key string) bool {
	now := time.Now()
	cutoff := now.Add(-rl.window)

	rl.mu.Lock()
	defer rl.mu.Unlock()

	hits := rl.entries[key]
	keep := hits[:0]
	for _, ts := range hits {
		if ts.After(cutoff) {
			keep = append(keep, ts)
		}
	}
	if len(keep) >= rl.max {
		rl.entries[key] = keep
		return false
	}
	rl.entries[key] = append(keep, now)
	if len(rl.entries) > 2048 {
		for k, v := range rl.entries {
			if len(v) == 0 || !v[len(v)-1].After(cutoff) {
				delete(rl.entries, k)
			}
		}
	}
	return true
}

func (s *Server) requireAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if s.store == nil {
			writeError(w, http.StatusServiceUnavailable, "database unavailable")
			return
		}
		token := readSessionToken(r)
		if token == "" {
			writeError(w, http.StatusUnauthorized, "authentication required")
			return
		}
		u, sess, err := s.store.GetSessionUser(token)
		if err != nil {
			if errors.Is(err, store.ErrUnauthorized) {
				clearSessionCookie(w, r)
				writeError(w, http.StatusUnauthorized, "session expired or invalid")
				return
			}
			s.log.Error("session lookup failed", "err", err)
			writeError(w, http.StatusInternalServerError, "authentication error")
			return
		}
		ctx := context.WithValue(r.Context(), ctxUserKey, u)
		ctx = context.WithValue(ctx, ctxSessionKey, sess)
		next(w, r.WithContext(ctx))
	}
}

func (s *Server) handleRegister(w http.ResponseWriter, r *http.Request) {
	if s.store == nil {
		writeError(w, http.StatusServiceUnavailable, "database unavailable")
		return
	}
	if !s.authLimiter.allow("reg:" + clientIP(r)) {
		writeError(w, http.StatusTooManyRequests, "too many attempts, please try again later")
		return
	}
	if !allowRegistration() {
		count, err := s.store.CountUsers()
		if err != nil {
			s.log.Error("count users failed", "err", err)
			writeError(w, http.StatusInternalServerError, "failed to check registration status")
			return
		}
		if count >= 1 {
			writeError(w, http.StatusForbidden, "registration disabled")
			return
		}
	}

	var body struct {
		Email    string          `json:"email"`
		Name     string          `json:"name"`
		Password string          `json:"password"`
		Settings json.RawMessage `json:"settings"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16*1024)).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}

	email := strings.ToLower(strings.TrimSpace(body.Email))
	if email == "" || !strings.Contains(email, "@") || !strings.Contains(email, ".") {
		writeError(w, http.StatusBadRequest, "valid email address is required")
		return
	}
	if len(body.Password) < minPasswordLen {
		writeError(w, http.StatusBadRequest, "password must be at least 6 characters")
		return
	}

	u, err := s.store.CreateUser(email, body.Name, body.Password, body.Settings)
	if errors.Is(err, store.ErrEmailTaken) {
		writeError(w, http.StatusConflict, "an account with this email already exists")
		return
	}
	if err != nil {
		s.log.Error("create user failed", "err", err)
		writeError(w, http.StatusInternalServerError, "failed to create account")
		return
	}

	rawToken, _, err := s.store.CreateSession(u.ID, r.UserAgent(), sessionTTL)
	if err != nil {
		s.log.Error("create session failed", "err", err)
		writeError(w, http.StatusInternalServerError, "failed to create session")
		return
	}
	setSessionCookie(w, r, rawToken)
	writeJSON(w, http.StatusCreated, makeAuthPayload(u))
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	if s.store == nil {
		writeError(w, http.StatusServiceUnavailable, "database unavailable")
		return
	}
	if !s.authLimiter.allow("login:" + clientIP(r)) {
		writeError(w, http.StatusTooManyRequests, "too many login attempts, please try again later")
		return
	}

	var body struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	email := strings.TrimSpace(body.Email)
	if email == "" || body.Password == "" {
		writeError(w, http.StatusBadRequest, "email and password are required")
		return
	}

	u, err := s.store.AuthenticateUser(email, body.Password)
	if errors.Is(err, store.ErrInvalidCredentials) {
		writeError(w, http.StatusUnauthorized, "invalid email or password")
		return
	}
	if err != nil {
		s.log.Error("authenticate failed", "err", err)
		writeError(w, http.StatusInternalServerError, "failed to sign in")
		return
	}

	rawToken, _, err := s.store.CreateSession(u.ID, r.UserAgent(), sessionTTL)
	if err != nil {
		s.log.Error("create session failed", "err", err)
		writeError(w, http.StatusInternalServerError, "failed to create session")
		return
	}
	setSessionCookie(w, r, rawToken)
	writeJSON(w, http.StatusOK, makeAuthPayload(u))
}

func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request) {
	if s.store != nil {
		if token := readSessionToken(r); token != "" {
			_ = s.store.DeleteSession(token)
		}
	}
	clearSessionCookie(w, r)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleLogoutOthers(w http.ResponseWriter, r *http.Request) {
	u, _ := authUserFromContext(r.Context())
	sess, _ := authSessionFromContext(r.Context())
	if err := s.store.DeleteOtherSessions(u.ID, sess.ID); err != nil {
		s.log.Error("logout others failed", "err", err)
		writeError(w, http.StatusInternalServerError, "failed to revoke other sessions")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	if s.store == nil {
		writeError(w, http.StatusServiceUnavailable, "database unavailable")
		return
	}
	token := readSessionToken(r)
	if token == "" {
		writeError(w, http.StatusUnauthorized, "not signed in")
		return
	}
	u, _, err := s.store.GetSessionUser(token)
	if err != nil {
		if errors.Is(err, store.ErrUnauthorized) {
			clearSessionCookie(w, r)
			writeError(w, http.StatusUnauthorized, "session expired or invalid")
			return
		}
		s.log.Error("get session user failed", "err", err)
		writeError(w, http.StatusInternalServerError, "failed to load account")
		return
	}
	writeJSON(w, http.StatusOK, makeAuthPayload(u))
}

func (s *Server) handleUpdateProfile(w http.ResponseWriter, r *http.Request) {
	u, _ := authUserFromContext(r.Context())
	var body struct {
		Name     *string         `json:"name"`
		Settings json.RawMessage `json:"settings"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32*1024)).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	if body.Name != nil && strings.TrimSpace(*body.Name) == "" {
		writeError(w, http.StatusBadRequest, "display name cannot be empty")
		return
	}
	if len(body.Settings) > 0 && string(body.Settings) != "null" && !json.Valid(body.Settings) {
		writeError(w, http.StatusBadRequest, "invalid settings json")
		return
	}

	updated, err := s.store.UpdateUserProfile(u.ID, body.Name, body.Settings)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}
	if err != nil {
		s.log.Error("update profile failed", "err", err)
		writeError(w, http.StatusInternalServerError, "failed to update profile")
		return
	}
	writeJSON(w, http.StatusOK, makeAuthPayload(updated))
}

func (s *Server) handleChangePassword(w http.ResponseWriter, r *http.Request) {
	u, _ := authUserFromContext(r.Context())
	sess, _ := authSessionFromContext(r.Context())

	var body struct {
		CurrentPassword string `json:"currentPassword"`
		NewPassword     string `json:"newPassword"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	if body.CurrentPassword == "" {
		writeError(w, http.StatusBadRequest, "current password is required")
		return
	}
	if len(body.NewPassword) < minPasswordLen {
		writeError(w, http.StatusBadRequest, "new password must be at least 6 characters")
		return
	}

	if err := s.store.UpdateUserPassword(u.ID, body.CurrentPassword, body.NewPassword); err != nil {
		if errors.Is(err, store.ErrInvalidCredentials) {
			writeError(w, http.StatusUnauthorized, "current password is incorrect")
			return
		}
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "user not found")
			return
		}
		s.log.Error("change password failed", "err", err)
		writeError(w, http.StatusInternalServerError, "failed to change password")
		return
	}
	_ = s.store.DeleteOtherSessions(u.ID, sess.ID)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleListSessions(w http.ResponseWriter, r *http.Request) {
	u, _ := authUserFromContext(r.Context())
	sess, _ := authSessionFromContext(r.Context())
	sessions, err := s.store.ListUserSessions(u.ID, sess.ID)
	if err != nil {
		s.log.Error("list sessions failed", "err", err)
		writeError(w, http.StatusInternalServerError, "failed to list sessions")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sessions": sessions})
}

func (s *Server) handleDeleteSession(w http.ResponseWriter, r *http.Request) {
	u, _ := authUserFromContext(r.Context())
	sess, _ := authSessionFromContext(r.Context())
	targetID := r.PathValue("id")
	if err := s.store.DeleteSessionByID(u.ID, targetID); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "session not found")
			return
		}
		s.log.Error("delete session failed", "err", err)
		writeError(w, http.StatusInternalServerError, "failed to revoke session")
		return
	}
	if targetID == sess.ID {
		clearSessionCookie(w, r)
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
