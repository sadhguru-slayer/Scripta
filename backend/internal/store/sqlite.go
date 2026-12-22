package store

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"math"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

var ErrNotFound = errors.New("not found")

type Store struct {
	db *sql.DB
}

type PageSummary struct {
	ID           string `json:"id"`
	NotebookID   string `json:"notebookId"`
	Title        string `json:"title"`
	SortOrder    int    `json:"sortOrder"`
	BgType       string `json:"bgType"`
	ElementCount int    `json:"elementCount"`
	Pinned       bool   `json:"pinned"`
	ThumbnailSVG string `json:"thumbnailSvg,omitempty"`
	UpdatedAt    int64  `json:"updatedAt"`
}

type NotebookSummary struct {
	ID        string        `json:"id"`
	Title     string        `json:"title"`
	Color     string        `json:"color"`
	CreatedAt int64         `json:"createdAt"`
	UpdatedAt int64         `json:"updatedAt"`
	Pages     []PageSummary `json:"pages"`
}

type PageDetail struct {
	ID           string            `json:"id"`
	NotebookID   string            `json:"notebookId"`
	Title        string            `json:"title"`
	BgType       string            `json:"bgType"`
	Pinned       bool              `json:"pinned"`
	Camera       json.RawMessage   `json:"camera"`
	Elements     []json.RawMessage `json:"elements"`
	ElementCount int               `json:"elementCount"`
	ThumbnailSVG string            `json:"thumbnailSvg,omitempty"`
	UpdatedAt    int64             `json:"updatedAt"`
}

type PageMetaUpdate struct {
	Title        *string
	BgType       *string
	Camera       json.RawMessage
	Pinned       *bool
	ThumbnailSVG *string
}

type WorkspaceStats struct {
	Notebooks       int    `json:"notebooks"`
	Pages           int    `json:"pages"`
	Elements        int    `json:"elements"`
	ActiveDaysLast7 int    `json:"activeDaysLast7"`
	UpdatedToday    int    `json:"updatedToday"`
	DaysActive      []bool `json:"daysActive"`
}

type BackupPage struct {
	ID           string            `json:"id"`
	NotebookID   string            `json:"notebookId"`
	Title        string            `json:"title"`
	SortOrder    int               `json:"sortOrder"`
	BgType       string            `json:"bgType"`
	Pinned       bool              `json:"pinned"`
	Camera       json.RawMessage   `json:"camera"`
	Elements     []json.RawMessage `json:"elements"`
	ThumbnailSVG string            `json:"thumbnailSvg,omitempty"`
	UpdatedAt    int64             `json:"updatedAt"`
}

type BackupNotebook struct {
	ID        string       `json:"id"`
	Title     string       `json:"title"`
	Color     string       `json:"color"`
	CreatedAt int64        `json:"createdAt"`
	UpdatedAt int64        `json:"updatedAt"`
	Pages     []BackupPage `json:"pages"`
}

type BackupBundle struct {
	Version    int              `json:"version"`
	ExportedAt int64            `json:"exportedAt"`
	Notebooks  []BackupNotebook `json:"notebooks"`
}

type ElementInput struct {
	ID        string          `json:"id"`
	DeviceID  string          `json:"deviceId,omitempty"`
	CreatedAt int64           `json:"createdAt"`
	Raw       json.RawMessage `json:"-"`
}

func Open(dbPath string) (*Store, error) {
	if dbPath != ":memory:" {
		if dir := filepath.Dir(dbPath); dir != "" && dir != "." {
			if err := os.MkdirAll(dir, 0o755); err != nil {
				return nil, fmt.Errorf("mkdir db dir: %w", err)
			}
		}
	}

	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		return nil, err
	}
	// Single connection keeps SQLite memory footprint minimal and avoids write lock contention.
	db.SetMaxOpenConns(1)

	pragmas := []string{
		"PRAGMA journal_mode = WAL;",
		"PRAGMA synchronous = NORMAL;",
		"PRAGMA cache_size = -2000;",
		"PRAGMA busy_timeout = 5000;",
		"PRAGMA foreign_keys = ON;",
	}
	for _, p := range pragmas {
		if _, err := db.Exec(p); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("exec %s: %w", p, err)
		}
	}

	s := &Store{db: db}
	if err := s.migrate(); err != nil {
		_ = db.Close()
		return nil, err
	}
	if err := s.backfillMetadata(); err != nil {
		_ = db.Close()
		return nil, err
	}
	return s, nil
}

func (s *Store) Close() error {
	_, _ = s.db.Exec("PRAGMA wal_checkpoint(TRUNCATE);")
	return s.db.Close()
}

func (s *Store) migrate() error {
	const schema = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_login_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  user_agent TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS notebooks (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#38bdf8',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pages (
  id TEXT PRIMARY KEY,
  notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  bg_type TEXT NOT NULL DEFAULT 'dots',
  camera_json TEXT NOT NULL DEFAULT '{"x":0,"y":0,"zoom":1}',
  pinned INTEGER NOT NULL DEFAULT 0,
  element_count INTEGER NOT NULL DEFAULT 0,
  thumbnail_svg TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS elements (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  device_id TEXT,
  data_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
`
	if _, err := s.db.Exec(schema); err != nil {
		return err
	}

	additions := []struct {
		table string
		col   string
		def   string
	}{
		{"notebooks", "user_id", "TEXT REFERENCES users(id) ON DELETE CASCADE"},
		{"notebooks", "color", "TEXT NOT NULL DEFAULT '#38bdf8'"},
		{"pages", "pinned", "INTEGER NOT NULL DEFAULT 0"},
		{"pages", "element_count", "INTEGER NOT NULL DEFAULT 0"},
		{"pages", "thumbnail_svg", "TEXT NOT NULL DEFAULT ''"},
	}
	for _, a := range additions {
		if err := s.addColumnIfMissing(a.table, a.col, a.def); err != nil {
			return err
		}
	}

	const indexes = `
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email
  ON users(email COLLATE NOCASE);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_token_hash
  ON sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_sessions_user_active
  ON sessions(user_id, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_expires
  ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_notebooks_user_updated
  ON notebooks(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_pages_notebook_sort
  ON pages(notebook_id, pinned DESC, sort_order ASC, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_pages_updated_at
  ON pages(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_elements_page_created
  ON elements(page_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_elements_device
  ON elements(device_id) WHERE device_id IS NOT NULL AND device_id != '';
`
	if _, err := s.db.Exec(indexes); err != nil {
		return err
	}
	return nil
}

func (s *Store) addColumnIfMissing(table, col, def string) error {
	rows, err := s.db.Query(fmt.Sprintf("PRAGMA table_info(%s)", table))
	if err != nil {
		return err
	}
	found := false
	for rows.Next() {
		var cid int
		var name, ctype string
		var notnull int
		var dflt sql.NullString
		var pk int
		if err := rows.Scan(&cid, &name, &ctype, &notnull, &dflt, &pk); err != nil {
			_ = rows.Close()
			return err
		}
		if name == col {
			found = true
		}
	}
	_ = rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	if found {
		return nil
	}
	_, err = s.db.Exec(fmt.Sprintf("ALTER TABLE %s ADD COLUMN %s %s", table, col, def))
	return err
}

func (s *Store) backfillMetadata() error {
	// Keep stored element_count accurate for legacy rows.
	if _, err := s.db.Exec(`
		UPDATE pages
		SET element_count = (SELECT COUNT(*) FROM elements e WHERE e.page_id = pages.id)
		WHERE element_count != (SELECT COUNT(*) FROM elements e WHERE e.page_id = pages.id)
	`); err != nil {
		return err
	}

	// Build preview SVGs for any existing pages that have elements but no cached thumbnail yet.
	rows, err := s.db.Query(`SELECT id FROM pages WHERE element_count > 0 AND (thumbnail_svg = '' OR thumbnail_svg IS NULL)`)
	if err != nil {
		return err
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			_ = rows.Close()
			return err
		}
		ids = append(ids, id)
	}
	_ = rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	for _, id := range ids {
		svg, err := s.BuildPreviewSVG(id)
		if err == nil && svg != "" {
			_, _ = s.db.Exec(`UPDATE pages SET thumbnail_svg = ? WHERE id = ?`, svg, id)
		}
	}
	return nil
}

func (s *Store) ListNotebooks() ([]NotebookSummary, error) {
	rows, err := s.db.Query(`SELECT id, title, color, created_at, updated_at FROM notebooks ORDER BY updated_at DESC`)
	if err != nil {
		return nil, err
	}
	var list []NotebookSummary
	byID := make(map[string]int)
	for rows.Next() {
		var nb NotebookSummary
		if err := rows.Scan(&nb.ID, &nb.Title, &nb.Color, &nb.CreatedAt, &nb.UpdatedAt); err != nil {
			_ = rows.Close()
			return nil, err
		}
		if nb.Color == "" {
			nb.Color = "#38bdf8"
		}
		nb.Pages = []PageSummary{}
		byID[nb.ID] = len(list)
		list = append(list, nb)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return nil, err
	}
	_ = rows.Close()

	if len(list) == 0 {
		nb, err := s.CreateNotebook("My Notebook", "#38bdf8")
		if err != nil {
			return nil, err
		}
		return []NotebookSummary{nb}, nil
	}

	pRows, err := s.db.Query(`
		SELECT id, notebook_id, title, sort_order, bg_type, pinned, element_count, thumbnail_svg, updated_at
		FROM pages
		ORDER BY pinned DESC, sort_order ASC, updated_at DESC
	`)
	if err != nil {
		return nil, err
	}
	defer pRows.Close()
	for pRows.Next() {
		var p PageSummary
		var pinnedInt int
		if err := pRows.Scan(&p.ID, &p.NotebookID, &p.Title, &p.SortOrder, &p.BgType, &pinnedInt, &p.ElementCount, &p.ThumbnailSVG, &p.UpdatedAt); err != nil {
			return nil, err
		}
		p.Pinned = pinnedInt != 0
		if idx, ok := byID[p.NotebookID]; ok {
			list[idx].Pages = append(list[idx].Pages, p)
		}
	}
	return list, pRows.Err()
}

func (s *Store) CreateNotebook(title, color string) (NotebookSummary, error) {
	if title == "" {
		title = "Untitled Notebook"
	}
	if color == "" {
		color = "#38bdf8"
	}
	now := time.Now().UnixMilli()
	nbID := newID("nb")
	pageID := newID("pg")

	tx, err := s.db.Begin()
	if err != nil {
		return NotebookSummary{}, err
	}
	defer func() { _ = tx.Rollback() }()

	if _, err := tx.Exec(
		`INSERT INTO notebooks (id, title, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
		nbID, title, color, now, now,
	); err != nil {
		return NotebookSummary{}, err
	}
	if _, err := tx.Exec(
		`INSERT INTO pages (id, notebook_id, title, sort_order, bg_type, camera_json, pinned, element_count, thumbnail_svg, updated_at) VALUES (?, ?, ?, 0, 'dots', '{"x":0,"y":0,"zoom":1}', 0, 0, '', ?)`,
		pageID, nbID, "Page 1", now,
	); err != nil {
		return NotebookSummary{}, err
	}
	if err := tx.Commit(); err != nil {
		return NotebookSummary{}, err
	}

	return NotebookSummary{
		ID:        nbID,
		Title:     title,
		Color:     color,
		CreatedAt: now,
		UpdatedAt: now,
		Pages: []PageSummary{
			{ID: pageID, NotebookID: nbID, Title: "Page 1", SortOrder: 0, BgType: "dots", ElementCount: 0, Pinned: false, UpdatedAt: now},
		},
	}, nil
}

func (s *Store) DeleteNotebook(id string) error {
	res, err := s.db.Exec(`DELETE FROM notebooks WHERE id = ?`, id)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) CreatePage(notebookID, title string) (PageSummary, error) {
	return s.CreatePageWithContent(notebookID, title, "dots", nil, nil, "")
}

func (s *Store) CreatePageWithContent(notebookID, title, bgType string, camera json.RawMessage, elements []json.RawMessage, thumbnailSVG string) (PageSummary, error) {
	now := time.Now().UnixMilli()
	var maxOrder sql.NullInt64
	if err := s.db.QueryRow(`SELECT MAX(sort_order) FROM pages WHERE notebook_id = ?`, notebookID).Scan(&maxOrder); err != nil {
		return PageSummary{}, err
	}
	nextOrder := 0
	if maxOrder.Valid {
		nextOrder = int(maxOrder.Int64) + 1
	}
	if title == "" {
		title = fmt.Sprintf("Page %d", nextOrder+1)
	}
	if bgType == "" {
		bgType = "dots"
	}
	if len(camera) == 0 {
		camera = json.RawMessage(`{"x":0,"y":0,"zoom":1}`)
	}

	tx, err := s.db.Begin()
	if err != nil {
		return PageSummary{}, err
	}
	defer func() { _ = tx.Rollback() }()

	pageID := newID("pg")
	elCount := len(elements)
	if _, err := tx.Exec(
		`INSERT INTO pages (id, notebook_id, title, sort_order, bg_type, camera_json, pinned, element_count, thumbnail_svg, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
		pageID, notebookID, title, nextOrder, bgType, string(camera), elCount, thumbnailSVG, now,
	); err != nil {
		return PageSummary{}, err
	}

	if elCount > 0 {
		stmt, err := tx.Prepare(`INSERT INTO elements (id, page_id, device_id, data_json, created_at) VALUES (?, ?, ?, ?, ?)`)
		if err != nil {
			return PageSummary{}, err
		}
		defer stmt.Close()
		for i, raw := range elements {
			var meta struct {
				ID        string `json:"id"`
				DeviceID  string `json:"deviceId"`
				CreatedAt int64  `json:"createdAt"`
			}
			_ = json.Unmarshal(raw, &meta)
			if meta.ID == "" {
				meta.ID = fmt.Sprintf("el_%d_%d", now, i)
			}
			// Always namespace restored IDs if colliding with existing rows
			idToUse := meta.ID
			if meta.CreatedAt == 0 {
				meta.CreatedAt = now + int64(i)
			}
			if _, err := stmt.Exec(idToUse, pageID, meta.DeviceID, string(raw), meta.CreatedAt); err != nil {
				// Retry once with unique ID on PK collision (e.g. duplicated template)
				idToUse = newID("el")
				if _, err2 := stmt.Exec(idToUse, pageID, meta.DeviceID, string(raw), meta.CreatedAt); err2 != nil {
					return PageSummary{}, err2
				}
			}
		}
	}

	_, _ = tx.Exec(`UPDATE notebooks SET updated_at = ? WHERE id = ?`, now, notebookID)
	if err := tx.Commit(); err != nil {
		return PageSummary{}, err
	}

	if elCount > 0 && thumbnailSVG == "" {
		if svg, err := s.BuildPreviewSVG(pageID); err == nil && svg != "" {
			thumbnailSVG = svg
			_, _ = s.db.Exec(`UPDATE pages SET thumbnail_svg = ? WHERE id = ?`, svg, pageID)
		}
	}

	return PageSummary{
		ID:           pageID,
		NotebookID:   notebookID,
		Title:        title,
		SortOrder:    nextOrder,
		BgType:       bgType,
		ElementCount: elCount,
		Pinned:       false,
		ThumbnailSVG: thumbnailSVG,
		UpdatedAt:    now,
	}, nil
}

func (s *Store) DeletePage(id string) error {
	res, err := s.db.Exec(`DELETE FROM pages WHERE id = ?`, id)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) GetPage(id string) (PageDetail, error) {
	var p PageDetail
	var camStr string
	var pinnedInt int
	err := s.db.QueryRow(
		`SELECT id, notebook_id, title, bg_type, pinned, camera_json, element_count, thumbnail_svg, updated_at FROM pages WHERE id = ?`,
		id,
	).Scan(&p.ID, &p.NotebookID, &p.Title, &p.BgType, &pinnedInt, &camStr, &p.ElementCount, &p.ThumbnailSVG, &p.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return PageDetail{}, ErrNotFound
	}
	if err != nil {
		return PageDetail{}, err
	}
	p.Pinned = pinnedInt != 0
	p.Camera = json.RawMessage(camStr)
	p.Elements = []json.RawMessage{}

	rows, err := s.db.Query(`SELECT data_json FROM elements WHERE page_id = ? ORDER BY created_at ASC`, id)
	if err != nil {
		return PageDetail{}, err
	}
	defer rows.Close()
	for rows.Next() {
		var raw string
		if err := rows.Scan(&raw); err != nil {
			return PageDetail{}, err
		}
		p.Elements = append(p.Elements, json.RawMessage(raw))
	}
	p.ElementCount = len(p.Elements)
	return p, rows.Err()
}

// SavePage saves page metadata and optionally replaces all elements.
// IMPORTANT: when elements is nil (omitted in JSON), existing elements are preserved.
func (s *Store) SavePage(id, title, bgType string, camera json.RawMessage, elements []json.RawMessage, thumbnailSVG *string) error {
	now := time.Now().UnixMilli()
	if bgType == "" {
		bgType = "dots"
	}
	if len(camera) == 0 {
		camera = json.RawMessage(`{"x":0,"y":0,"zoom":1}`)
	}

	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	setClauses := []string{"bg_type = ?", "camera_json = ?", "updated_at = ?"}
	args := []any{bgType, string(camera), now}
	if title != "" {
		setClauses = append(setClauses, "title = ?")
		args = append(args, title)
	}
	if thumbnailSVG != nil {
		setClauses = append(setClauses, "thumbnail_svg = ?")
		args = append(args, *thumbnailSVG)
	}
	if elements != nil {
		setClauses = append(setClauses, "element_count = ?")
		args = append(args, len(elements))
	}
	args = append(args, id)

	res, err := tx.Exec(fmt.Sprintf(`UPDATE pages SET %s WHERE id = ?`, strings.Join(setClauses, ", ")), args...)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}

	if elements != nil {
		if _, err := tx.Exec(`DELETE FROM elements WHERE page_id = ?`, id); err != nil {
			return err
		}

		if len(elements) > 0 {
			stmt, err := tx.Prepare(`INSERT INTO elements (id, page_id, device_id, data_json, created_at) VALUES (?, ?, ?, ?, ?)`)
			if err != nil {
				return err
			}
			defer stmt.Close()

			seen := make(map[string]struct{}, len(elements))
			for i, raw := range elements {
				var meta struct {
					ID        string `json:"id"`
					DeviceID  string `json:"deviceId"`
					CreatedAt int64  `json:"createdAt"`
				}
				_ = json.Unmarshal(raw, &meta)
				if meta.ID == "" {
					meta.ID = fmt.Sprintf("el_%d_%d", now, i)
				}
				if _, dup := seen[meta.ID]; dup {
					meta.ID = fmt.Sprintf("%s_%d", meta.ID, i)
				}
				seen[meta.ID] = struct{}{}
				if meta.CreatedAt == 0 {
					meta.CreatedAt = now + int64(i)
				}
				if _, err := stmt.Exec(meta.ID, id, meta.DeviceID, string(raw), meta.CreatedAt); err != nil {
					return err
				}
			}
		}
	}

	_, _ = tx.Exec(`UPDATE notebooks SET updated_at = ? WHERE id = (SELECT notebook_id FROM pages WHERE id = ?)`, now, id)
	return tx.Commit()
}

func (s *Store) UpdatePageMeta(id string, u PageMetaUpdate) error {
	now := time.Now().UnixMilli()
	setClauses := []string{"updated_at = ?"}
	args := []any{now}
	if u.Title != nil && *u.Title != "" {
		setClauses = append(setClauses, "title = ?")
		args = append(args, *u.Title)
	}
	if u.BgType != nil && *u.BgType != "" {
		setClauses = append(setClauses, "bg_type = ?")
		args = append(args, *u.BgType)
	}
	if len(u.Camera) > 0 {
		setClauses = append(setClauses, "camera_json = ?")
		args = append(args, string(u.Camera))
	}
	if u.Pinned != nil {
		pv := 0
		if *u.Pinned {
			pv = 1
		}
		setClauses = append(setClauses, "pinned = ?")
		args = append(args, pv)
	}
	if u.ThumbnailSVG != nil {
		setClauses = append(setClauses, "thumbnail_svg = ?")
		args = append(args, *u.ThumbnailSVG)
	}
	args = append(args, id)

	res, err := s.db.Exec(fmt.Sprintf(`UPDATE pages SET %s WHERE id = ?`, strings.Join(setClauses, ", ")), args...)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) UpdateNotebookMeta(id string, title *string, color *string) error {
	now := time.Now().UnixMilli()
	setClauses := []string{"updated_at = ?"}
	args := []any{now}
	if title != nil && *title != "" {
		setClauses = append(setClauses, "title = ?")
		args = append(args, *title)
	}
	if color != nil && *color != "" {
		setClauses = append(setClauses, "color = ?")
		args = append(args, *color)
	}
	args = append(args, id)

	res, err := s.db.Exec(fmt.Sprintf(`UPDATE notebooks SET %s WHERE id = ?`, strings.Join(setClauses, ", ")), args...)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) RenameNotebook(id, title string) error {
	return s.UpdateNotebookMeta(id, &title, nil)
}

func (s *Store) RenamePage(id, title string) error {
	return s.UpdatePageMeta(id, PageMetaUpdate{Title: &title})
}

func (s *Store) Stats() (WorkspaceStats, error) {
	var st WorkspaceStats
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM notebooks`).Scan(&st.Notebooks)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM pages`).Scan(&st.Pages)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM elements`).Scan(&st.Elements)

	days := make([]bool, 7)
	now := time.Now()
	todayStart := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	sevenDaysAgoMs := todayStart.AddDate(0, 0, -6).UnixMilli()

	rows, err := s.db.Query(`SELECT updated_at FROM pages WHERE updated_at >= ?`, sevenDaysAgoMs)
	if err == nil {
		defer rows.Close()
		todayMs := todayStart.UnixMilli()
		for rows.Next() {
			var ts int64
			if err := rows.Scan(&ts); err != nil {
				continue
			}
			if ts >= todayMs {
				st.UpdatedToday++
			}
			dayIdx := int((ts - sevenDaysAgoMs) / (24 * 60 * 60 * 1000))
			if dayIdx >= 0 && dayIdx < 7 {
				days[dayIdx] = true
			}
		}
	}
	for _, active := range days {
		if active {
			st.ActiveDaysLast7++
		}
	}
	st.DaysActive = days
	return st, nil
}

func (s *Store) ExportAll() (BackupBundle, error) {
	nbs, err := s.ListNotebooks()
	if err != nil {
		return BackupBundle{}, err
	}
	out := BackupBundle{
		Version:    1,
		ExportedAt: time.Now().UnixMilli(),
		Notebooks:  make([]BackupNotebook, 0, len(nbs)),
	}
	for _, nb := range nbs {
		bnb := BackupNotebook{
			ID:        nb.ID,
			Title:     nb.Title,
			Color:     nb.Color,
			CreatedAt: nb.CreatedAt,
			UpdatedAt: nb.UpdatedAt,
			Pages:     make([]BackupPage, 0, len(nb.Pages)),
		}
		for _, p := range nb.Pages {
			detail, err := s.GetPage(p.ID)
			if err != nil {
				continue
			}
			bnb.Pages = append(bnb.Pages, BackupPage{
				ID:           detail.ID,
				NotebookID:   detail.NotebookID,
				Title:        detail.Title,
				SortOrder:    p.SortOrder,
				BgType:       detail.BgType,
				Pinned:       detail.Pinned,
				Camera:       detail.Camera,
				Elements:     detail.Elements,
				ThumbnailSVG: detail.ThumbnailSVG,
				UpdatedAt:    detail.UpdatedAt,
			})
		}
		out.Notebooks = append(out.Notebooks, bnb)
	}
	return out, nil
}

func (s *Store) ListNotebooksForUser(userID string) ([]NotebookSummary, error) {
	rows, err := s.db.Query(
		`SELECT id, title, color, created_at, updated_at FROM notebooks WHERE user_id = ? ORDER BY updated_at DESC`,
		userID,
	)
	if err != nil {
		return nil, err
	}
	var list []NotebookSummary
	byID := make(map[string]int)
	for rows.Next() {
		var nb NotebookSummary
		if err := rows.Scan(&nb.ID, &nb.Title, &nb.Color, &nb.CreatedAt, &nb.UpdatedAt); err != nil {
			_ = rows.Close()
			return nil, err
		}
		if nb.Color == "" {
			nb.Color = "#38bdf8"
		}
		nb.Pages = []PageSummary{}
		byID[nb.ID] = len(list)
		list = append(list, nb)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return nil, err
	}
	_ = rows.Close()

	if len(list) == 0 {
		nb, err := s.CreateNotebookForUser(userID, "My Notebook", "#38bdf8")
		if err != nil {
			return nil, err
		}
		return []NotebookSummary{nb}, nil
	}

	pRows, err := s.db.Query(`
		SELECT p.id, p.notebook_id, p.title, p.sort_order, p.bg_type, p.pinned, p.element_count, p.thumbnail_svg, p.updated_at
		FROM pages p
		JOIN notebooks n ON n.id = p.notebook_id
		WHERE n.user_id = ?
		ORDER BY p.pinned DESC, p.sort_order ASC, p.updated_at DESC
	`, userID)
	if err != nil {
		return nil, err
	}
	defer pRows.Close()
	for pRows.Next() {
		var p PageSummary
		var pinnedInt int
		if err := pRows.Scan(&p.ID, &p.NotebookID, &p.Title, &p.SortOrder, &p.BgType, &pinnedInt, &p.ElementCount, &p.ThumbnailSVG, &p.UpdatedAt); err != nil {
			return nil, err
		}
		p.Pinned = pinnedInt != 0
		if idx, ok := byID[p.NotebookID]; ok {
			list[idx].Pages = append(list[idx].Pages, p)
		}
	}
	return list, pRows.Err()
}

func (s *Store) CreateNotebookForUser(userID, title, color string) (NotebookSummary, error) {
	if title == "" {
		title = "Untitled Notebook"
	}
	if color == "" {
		color = "#38bdf8"
	}
	now := time.Now().UnixMilli()
	nbID := newID("nb")
	pageID := newID("pg")

	tx, err := s.db.Begin()
	if err != nil {
		return NotebookSummary{}, err
	}
	defer func() { _ = tx.Rollback() }()

	if _, err := tx.Exec(
		`INSERT INTO notebooks (id, user_id, title, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
		nbID, userID, title, color, now, now,
	); err != nil {
		return NotebookSummary{}, err
	}
	if _, err := tx.Exec(
		`INSERT INTO pages (id, notebook_id, title, sort_order, bg_type, camera_json, pinned, element_count, thumbnail_svg, updated_at) VALUES (?, ?, ?, 0, 'dots', '{"x":0,"y":0,"zoom":1}', 0, 0, '', ?)`,
		pageID, nbID, "Page 1", now,
	); err != nil {
		return NotebookSummary{}, err
	}
	if err := tx.Commit(); err != nil {
		return NotebookSummary{}, err
	}

	return NotebookSummary{
		ID:        nbID,
		Title:     title,
		Color:     color,
		CreatedAt: now,
		UpdatedAt: now,
		Pages: []PageSummary{
			{ID: pageID, NotebookID: nbID, Title: "Page 1", SortOrder: 0, BgType: "dots", ElementCount: 0, Pinned: false, UpdatedAt: now},
		},
	}, nil
}

func (s *Store) UpdateNotebookMetaForUser(userID, id string, title, color *string) error {
	now := time.Now().UnixMilli()
	setClauses := []string{"updated_at = ?"}
	args := []any{now}
	if title != nil && *title != "" {
		setClauses = append(setClauses, "title = ?")
		args = append(args, *title)
	}
	if color != nil && *color != "" {
		setClauses = append(setClauses, "color = ?")
		args = append(args, *color)
	}
	args = append(args, id, userID)

	res, err := s.db.Exec(
		fmt.Sprintf(`UPDATE notebooks SET %s WHERE id = ? AND user_id = ?`, strings.Join(setClauses, ", ")),
		args...,
	)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) DeleteNotebookForUser(userID, id string) error {
	res, err := s.db.Exec(`DELETE FROM notebooks WHERE id = ? AND user_id = ?`, id, userID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) CreatePageWithContentForUser(userID, notebookID, title, bgType string, camera json.RawMessage, elements []json.RawMessage, thumbnailSVG string) (PageSummary, error) {
	var exists int
	err := s.db.QueryRow(`SELECT 1 FROM notebooks WHERE id = ? AND user_id = ?`, notebookID, userID).Scan(&exists)
	if errors.Is(err, sql.ErrNoRows) {
		return PageSummary{}, ErrNotFound
	}
	if err != nil {
		return PageSummary{}, err
	}
	return s.CreatePageWithContent(notebookID, title, bgType, camera, elements, thumbnailSVG)
}

func (s *Store) GetPageForUser(userID, id string) (PageDetail, error) {
	var p PageDetail
	var camStr string
	var pinnedInt int
	err := s.db.QueryRow(`
		SELECT p.id, p.notebook_id, p.title, p.bg_type, p.pinned, p.camera_json, p.element_count, p.thumbnail_svg, p.updated_at
		FROM pages p
		JOIN notebooks n ON n.id = p.notebook_id
		WHERE p.id = ? AND n.user_id = ?
	`, id, userID).Scan(&p.ID, &p.NotebookID, &p.Title, &p.BgType, &pinnedInt, &camStr, &p.ElementCount, &p.ThumbnailSVG, &p.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return PageDetail{}, ErrNotFound
	}
	if err != nil {
		return PageDetail{}, err
	}
	p.Pinned = pinnedInt != 0
	p.Camera = json.RawMessage(camStr)
	p.Elements = []json.RawMessage{}

	rows, err := s.db.Query(`SELECT data_json FROM elements WHERE page_id = ? ORDER BY created_at ASC`, id)
	if err != nil {
		return PageDetail{}, err
	}
	defer rows.Close()
	for rows.Next() {
		var raw string
		if err := rows.Scan(&raw); err != nil {
			return PageDetail{}, err
		}
		p.Elements = append(p.Elements, json.RawMessage(raw))
	}
	p.ElementCount = len(p.Elements)
	return p, rows.Err()
}

func (s *Store) SavePageForUser(userID, id, title, bgType string, camera json.RawMessage, elements []json.RawMessage, thumbnailSVG *string) error {
	now := time.Now().UnixMilli()
	if bgType == "" {
		bgType = "dots"
	}
	if len(camera) == 0 {
		camera = json.RawMessage(`{"x":0,"y":0,"zoom":1}`)
	}

	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	setClauses := []string{"bg_type = ?", "camera_json = ?", "updated_at = ?"}
	args := []any{bgType, string(camera), now}
	if title != "" {
		setClauses = append(setClauses, "title = ?")
		args = append(args, title)
	}
	if thumbnailSVG != nil {
		setClauses = append(setClauses, "thumbnail_svg = ?")
		args = append(args, *thumbnailSVG)
	}
	if elements != nil {
		setClauses = append(setClauses, "element_count = ?")
		args = append(args, len(elements))
	}
	args = append(args, id, userID)

	res, err := tx.Exec(
		fmt.Sprintf(`UPDATE pages SET %s WHERE id = ? AND notebook_id IN (SELECT id FROM notebooks WHERE user_id = ?)`, strings.Join(setClauses, ", ")),
		args...,
	)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}

	if elements != nil {
		if _, err := tx.Exec(`DELETE FROM elements WHERE page_id = ?`, id); err != nil {
			return err
		}
		if len(elements) > 0 {
			stmt, err := tx.Prepare(`INSERT INTO elements (id, page_id, device_id, data_json, created_at) VALUES (?, ?, ?, ?, ?)`)
			if err != nil {
				return err
			}
			defer stmt.Close()

			seen := make(map[string]struct{}, len(elements))
			for i, raw := range elements {
				var meta struct {
					ID        string `json:"id"`
					DeviceID  string `json:"deviceId"`
					CreatedAt int64  `json:"createdAt"`
				}
				_ = json.Unmarshal(raw, &meta)
				if meta.ID == "" {
					meta.ID = fmt.Sprintf("el_%d_%d", now, i)
				}
				if _, dup := seen[meta.ID]; dup {
					meta.ID = fmt.Sprintf("%s_%d", meta.ID, i)
				}
				seen[meta.ID] = struct{}{}
				if meta.CreatedAt == 0 {
					meta.CreatedAt = now + int64(i)
				}
				if _, err := stmt.Exec(meta.ID, id, meta.DeviceID, string(raw), meta.CreatedAt); err != nil {
					return err
				}
			}
		}
	}

	_, _ = tx.Exec(`UPDATE notebooks SET updated_at = ? WHERE id = (SELECT notebook_id FROM pages WHERE id = ?) AND user_id = ?`, now, id, userID)
	return tx.Commit()
}

func (s *Store) UpdatePageMetaForUser(userID, id string, u PageMetaUpdate) error {
	now := time.Now().UnixMilli()
	setClauses := []string{"updated_at = ?"}
	args := []any{now}
	if u.Title != nil && *u.Title != "" {
		setClauses = append(setClauses, "title = ?")
		args = append(args, *u.Title)
	}
	if u.BgType != nil && *u.BgType != "" {
		setClauses = append(setClauses, "bg_type = ?")
		args = append(args, *u.BgType)
	}
	if len(u.Camera) > 0 {
		setClauses = append(setClauses, "camera_json = ?")
		args = append(args, string(u.Camera))
	}
	if u.Pinned != nil {
		pv := 0
		if *u.Pinned {
			pv = 1
		}
		setClauses = append(setClauses, "pinned = ?")
		args = append(args, pv)
	}
	if u.ThumbnailSVG != nil {
		setClauses = append(setClauses, "thumbnail_svg = ?")
		args = append(args, *u.ThumbnailSVG)
	}
	args = append(args, id, userID)

	res, err := s.db.Exec(
		fmt.Sprintf(`UPDATE pages SET %s WHERE id = ? AND notebook_id IN (SELECT id FROM notebooks WHERE user_id = ?)`, strings.Join(setClauses, ", ")),
		args...,
	)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) DeletePageForUser(userID, id string) error {
	res, err := s.db.Exec(
		`DELETE FROM pages WHERE id = ? AND notebook_id IN (SELECT id FROM notebooks WHERE user_id = ?)`,
		id, userID,
	)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) StatsForUser(userID string) (WorkspaceStats, error) {
	var st WorkspaceStats
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM notebooks WHERE user_id = ?`, userID).Scan(&st.Notebooks)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM pages p JOIN notebooks n ON n.id = p.notebook_id WHERE n.user_id = ?`, userID).Scan(&st.Pages)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM elements e JOIN pages p ON p.id = e.page_id JOIN notebooks n ON n.id = p.notebook_id WHERE n.user_id = ?`, userID).Scan(&st.Elements)

	days := make([]bool, 7)
	now := time.Now()
	todayStart := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	sevenDaysAgoMs := todayStart.AddDate(0, 0, -6).UnixMilli()

	rows, err := s.db.Query(`
		SELECT p.updated_at
		FROM pages p
		JOIN notebooks n ON n.id = p.notebook_id
		WHERE n.user_id = ? AND p.updated_at >= ?
	`, userID, sevenDaysAgoMs)
	if err == nil {
		defer rows.Close()
		todayMs := todayStart.UnixMilli()
		for rows.Next() {
			var ts int64
			if err := rows.Scan(&ts); err != nil {
				continue
			}
			if ts >= todayMs {
				st.UpdatedToday++
			}
			dayIdx := int((ts - sevenDaysAgoMs) / (24 * 60 * 60 * 1000))
			if dayIdx >= 0 && dayIdx < 7 {
				days[dayIdx] = true
			}
		}
	}
	for _, active := range days {
		if active {
			st.ActiveDaysLast7++
		}
	}
	st.DaysActive = days
	return st, nil
}

func (s *Store) ExportAllForUser(userID string) (BackupBundle, error) {
	nbs, err := s.ListNotebooksForUser(userID)
	if err != nil {
		return BackupBundle{}, err
	}
	out := BackupBundle{
		Version:    1,
		ExportedAt: time.Now().UnixMilli(),
		Notebooks:  make([]BackupNotebook, 0, len(nbs)),
	}
	for _, nb := range nbs {
		bnb := BackupNotebook{
			ID:        nb.ID,
			Title:     nb.Title,
			Color:     nb.Color,
			CreatedAt: nb.CreatedAt,
			UpdatedAt: nb.UpdatedAt,
			Pages:     make([]BackupPage, 0, len(nb.Pages)),
		}
		for _, p := range nb.Pages {
			detail, err := s.GetPageForUser(userID, p.ID)
			if err != nil {
				continue
			}
			bnb.Pages = append(bnb.Pages, BackupPage{
				ID:           detail.ID,
				NotebookID:   detail.NotebookID,
				Title:        detail.Title,
				SortOrder:    p.SortOrder,
				BgType:       detail.BgType,
				Pinned:       detail.Pinned,
				Camera:       detail.Camera,
				Elements:     detail.Elements,
				ThumbnailSVG: detail.ThumbnailSVG,
				UpdatedAt:    detail.UpdatedAt,
			})
		}
		out.Notebooks = append(out.Notebooks, bnb)
	}
	return out, nil
}

// BuildPreviewSVG creates a compact self-contained SVG preview from stored elements.
func (s *Store) BuildPreviewSVG(pageID string) (string, error) {
	rows, err := s.db.Query(`SELECT data_json FROM elements WHERE page_id = ? ORDER BY created_at DESC LIMIT 140`, pageID)
	if err != nil {
		return "", err
	}
	defer rows.Close()

	type pt struct {
		X float64 `json:"x"`
		Y float64 `json:"y"`
	}
	type rawEl struct {
		Kind        string  `json:"kind"`
		Tool        string  `json:"tool"`
		Shape       string  `json:"shape"`
		Variant     string  `json:"variant"`
		Color       string  `json:"color"`
		Fill        string  `json:"fill"`
		BaseWidth   float64 `json:"baseWidth"`
		StrokeWidth float64 `json:"strokeWidth"`
		X           float64 `json:"x"`
		Y           float64 `json:"y"`
		W           float64 `json:"w"`
		H           float64 `json:"h"`
		Start       pt      `json:"start"`
		End         pt      `json:"end"`
		Points      []pt    `json:"points"`
	}

	var elems []rawEl
	minX, minY := math.Inf(1), math.Inf(1)
	maxX, maxY := math.Inf(-1), math.Inf(-1)

	expand := func(x, y float64) {
		if x < minX {
			minX = x
		}
		if y < minY {
			minY = y
		}
		if x > maxX {
			maxX = x
		}
		if y > maxY {
			maxY = y
		}
	}

	for rows.Next() {
		var raw string
		if err := rows.Scan(&raw); err != nil {
			continue
		}
		var el rawEl
		if err := json.Unmarshal([]byte(raw), &el); err != nil {
			continue
		}
		if el.Color == "" {
			el.Color = "#38bdf8"
		}
		switch el.Kind {
		case "shape":
			expand(el.X, el.Y)
			expand(el.X+el.W, el.Y+el.H)
		case "connector":
			expand(el.Start.X, el.Start.Y)
			expand(el.End.X, el.End.Y)
		default:
			if len(el.Points) == 0 {
				continue
			}
			for _, p := range el.Points {
				expand(p.X, p.Y)
			}
		}
		elems = append(elems, el)
	}
	if err := rows.Err(); err != nil {
		return "", err
	}
	if len(elems) == 0 || math.IsInf(minX, 1) {
		return "", nil
	}

	w := math.Max(1, maxX-minX)
	h := math.Max(1, maxY-minY)
	pad := math.Max(20, math.Max(w, h)*0.08)
	vx, vy, vw, vh := minX-pad, minY-pad, w+pad*2, h+pad*2
	minStroke := math.Max(1.6, math.Max(vw, vh)*0.008)

	// Reverse DESC slice back into original drawing order
	for i, j := 0, len(elems)-1; i < j; i, j = i+1, j-1 {
		elems[i], elems[j] = elems[j], elems[i]
	}

	var b strings.Builder
	fmt.Fprintf(&b, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="%.0f %.0f %.0f %.0f" preserveAspectRatio="xMidYMid meet">`, vx, vy, vw, vh)

	for _, el := range elems {
		color := html.EscapeString(el.Color)
		switch el.Kind {
		case "shape":
			sw := math.Max(minStroke, el.StrokeWidth)
			fill := "none"
			if el.Fill != "" {
				fill = html.EscapeString(el.Fill)
			}
			switch el.Shape {
			case "ellipse":
				fmt.Fprintf(&b, `<ellipse cx="%.0f" cy="%.0f" rx="%.0f" ry="%.0f" fill="%s" stroke="%s" stroke-width="%.1f"/>`,
					el.X+el.W/2, el.Y+el.H/2, math.Max(1, el.W/2), math.Max(1, el.H/2), fill, color, sw)
			case "diamond":
				cx, cy := el.X+el.W/2, el.Y+el.H/2
				fmt.Fprintf(&b, `<polygon points="%.0f,%.0f %.0f,%.0f %.0f,%.0f %.0f,%.0f" fill="%s" stroke="%s" stroke-width="%.1f" stroke-linejoin="round"/>`,
					cx, el.Y, el.X+el.W, cy, cx, el.Y+el.H, el.X, cy, fill, color, sw)
			case "triangle":
				cx := el.X + el.W/2
				fmt.Fprintf(&b, `<polygon points="%.0f,%.0f %.0f,%.0f %.0f,%.0f" fill="%s" stroke="%s" stroke-width="%.1f" stroke-linejoin="round"/>`,
					cx, el.Y, el.X+el.W, el.Y+el.H, el.X, el.Y+el.H, fill, color, sw)
			case "parallelogram":
				skew := math.Min(el.W*0.22, el.H*0.35)
				fmt.Fprintf(&b, `<polygon points="%.0f,%.0f %.0f,%.0f %.0f,%.0f %.0f,%.0f" fill="%s" stroke="%s" stroke-width="%.1f" stroke-linejoin="round"/>`,
					el.X+skew, el.Y, el.X+el.W, el.Y, el.X+el.W-skew, el.Y+el.H, el.X, el.Y+el.H, fill, color, sw)
			case "hexagon":
				inset := math.Min(el.W*0.24, el.H*0.45)
				cy := el.Y + el.H/2
				fmt.Fprintf(&b, `<polygon points="%.0f,%.0f %.0f,%.0f %.0f,%.0f %.0f,%.0f %.0f,%.0f %.0f,%.0f" fill="%s" stroke="%s" stroke-width="%.1f" stroke-linejoin="round"/>`,
					el.X+inset, el.Y, el.X+el.W-inset, el.Y, el.X+el.W, cy, el.X+el.W-inset, el.Y+el.H, el.X+inset, el.Y+el.H, el.X, cy, fill, color, sw)
			case "pill":
				r := math.Min(el.W/2, el.H/2)
				fmt.Fprintf(&b, `<rect x="%.0f" y="%.0f" width="%.0f" height="%.0f" rx="%.0f" fill="%s" stroke="%s" stroke-width="%.1f"/>`,
					el.X, el.Y, el.W, el.H, r, fill, color, sw)
			case "cylinder":
				ry := math.Min(el.H*0.16, math.Min(20, el.W*0.25))
				rx := math.Max(1, el.W/2)
				fmt.Fprintf(&b, `<rect x="%.0f" y="%.0f" width="%.0f" height="%.0f" fill="%s" stroke="%s" stroke-width="%.1f"/><ellipse cx="%.0f" cy="%.0f" rx="%.0f" ry="%.0f" fill="%s" stroke="%s" stroke-width="%.1f"/>`,
					el.X, el.Y+ry, el.W, math.Max(1, el.H-ry*2), fill, color, sw, el.X+el.W/2, el.Y+ry, rx, ry, fill, color, sw)
			default:
				r := math.Min(8, math.Min(el.W, el.H)*0.2)
				fmt.Fprintf(&b, `<rect x="%.0f" y="%.0f" width="%.0f" height="%.0f" rx="%.0f" fill="%s" stroke="%s" stroke-width="%.1f"/>`,
					el.X, el.Y, el.W, el.H, r, fill, color, sw)
			}
		case "connector":
			sw := math.Max(minStroke, el.StrokeWidth)
			fmt.Fprintf(&b, `<line x1="%.0f" y1="%.0f" x2="%.0f" y2="%.0f" stroke="%s" stroke-width="%.1f" stroke-linecap="round"/>`,
				el.Start.X, el.Start.Y, el.End.X, el.End.Y, color, sw)
		default:
			if len(el.Points) == 1 {
				r := math.Max(minStroke*0.8, el.BaseWidth*0.6)
				fmt.Fprintf(&b, `<circle cx="%.0f" cy="%.0f" r="%.1f" fill="%s"/>`, el.Points[0].X, el.Points[0].Y, r, color)
				continue
			}
			opacity := ""
			sw := math.Max(minStroke, el.BaseWidth)
			if el.Tool == "highlighter" {
				opacity = ` opacity="0.45"`
				sw = math.Max(minStroke*2.2, el.BaseWidth*2.5)
			}
			step := 1
			if len(el.Points) > 10 {
				step = len(el.Points) / 8
				if step < 1 {
					step = 1
				}
			}
			b.WriteString(`<polyline fill="none" stroke="`)
			b.WriteString(color)
			fmt.Fprintf(&b, `" stroke-width="%.1f" stroke-linecap="round" stroke-linejoin="round"%s points="`, sw, opacity)
			for i := 0; i < len(el.Points); i += step {
				if i > 0 {
					b.WriteByte(' ')
				}
				fmt.Fprintf(&b, "%.0f,%.0f", el.Points[i].X, el.Points[i].Y)
			}
			last := el.Points[len(el.Points)-1]
			fmt.Fprintf(&b, " %.0f,%.0f\"/>", last.X, last.Y)
		}
	}
	b.WriteString("</svg>")
	return b.String(), nil
}

func newID(prefix string) string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return prefix + "_" + hex.EncodeToString(b)
}
