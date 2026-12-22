package store

import (
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

const (
	pbkdf2Iterations = 210_000
	pbkdf2SaltBytes  = 16
	pbkdf2KeyBytes   = 32
	sessionTokenSize = 32
	sessionTouchAge  = 5 * time.Minute
)

var (
	ErrEmailTaken         = errors.New("email already registered")
	ErrInvalidCredentials = errors.New("invalid email or password")
	ErrUnauthorized       = errors.New("unauthorized")
)

type User struct {
	ID          string          `json:"id"`
	Email       string          `json:"email"`
	Name        string          `json:"name"`
	Settings    json.RawMessage `json:"-"`
	CreatedAt   int64           `json:"createdAt"`
	UpdatedAt   int64           `json:"-"`
	LastLoginAt int64           `json:"lastLoginAt"`
}

type SessionInfo struct {
	ID         string `json:"id"`
	UserID     string `json:"-"`
	UserAgent  string `json:"userAgent"`
	CreatedAt  int64  `json:"createdAt"`
	LastSeenAt int64  `json:"lastSeenAt"`
	ExpiresAt  int64  `json:"expiresAt"`
	Current    bool   `json:"current"`
}

func normalizeEmail(email string) string {
	return strings.ToLower(strings.TrimSpace(email))
}

func normalizeSettingsJSON(raw json.RawMessage) string {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" || trimmed == "null" || !json.Valid([]byte(trimmed)) {
		return "{}"
	}
	return trimmed
}

func HashPassword(password string) (string, error) {
	salt := make([]byte, pbkdf2SaltBytes)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	dk, err := pbkdf2.Key(sha256.New, password, salt, pbkdf2Iterations, pbkdf2KeyBytes)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("pbkdf2-sha256$%d$%s$%s",
		pbkdf2Iterations,
		base64.RawStdEncoding.EncodeToString(salt),
		base64.RawStdEncoding.EncodeToString(dk),
	), nil
}

func VerifyPassword(password, encoded string) bool {
	parts := strings.Split(encoded, "$")
	if len(parts) != 4 || parts[0] != "pbkdf2-sha256" {
		return false
	}
	iters, err := strconv.Atoi(parts[1])
	if err != nil || iters <= 0 {
		return false
	}
	salt, err := base64.RawStdEncoding.DecodeString(parts[2])
	if err != nil {
		return false
	}
	expected, err := base64.RawStdEncoding.DecodeString(parts[3])
	if err != nil || len(expected) == 0 {
		return false
	}
	actual, err := pbkdf2.Key(sha256.New, password, salt, iters, len(expected))
	if err != nil {
		return false
	}
	return subtle.ConstantTimeCompare(actual, expected) == 1
}

func generateSessionToken() (string, string, error) {
	b := make([]byte, sessionTokenSize)
	if _, err := rand.Read(b); err != nil {
		return "", "", err
	}
	raw := base64.RawURLEncoding.EncodeToString(b)
	return raw, hashToken(raw), nil
}

func hashToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func (s *Store) CountUsers() (int, error) {
	var count int
	err := s.db.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&count)
	return count, err
}

func (s *Store) CreateUser(email, name, password string, settingsJSON json.RawMessage) (User, error) {
	normEmail := normalizeEmail(email)
	trimName := strings.TrimSpace(name)
	if trimName == "" {
		if idx := strings.IndexByte(normEmail, '@'); idx > 0 {
			trimName = normEmail[:idx]
		} else {
			trimName = "User"
		}
	}
	pwHash, err := HashPassword(password)
	if err != nil {
		return User{}, err
	}
	settingsStr := normalizeSettingsJSON(settingsJSON)
	now := time.Now().UnixMilli()
	userID := newID("usr")

	tx, err := s.db.Begin()
	if err != nil {
		return User{}, err
	}
	defer func() { _ = tx.Rollback() }()

	var existingUsers int
	if err := tx.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&existingUsers); err != nil {
		return User{}, err
	}

	if _, err := tx.Exec(`
		INSERT INTO users (id, email, name, password_hash, settings_json, created_at, updated_at, last_login_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)
	`, userID, normEmail, trimName, pwHash, settingsStr, now, now, now); err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return User{}, ErrEmailTaken
		}
		return User{}, err
	}

	// First registered user claims any legacy notebooks created before auth was enabled.
	if existingUsers == 0 {
		if _, err := tx.Exec(`UPDATE notebooks SET user_id = ? WHERE user_id IS NULL`, userID); err != nil {
			return User{}, err
		}
	}

	var nbCount int
	if err := tx.QueryRow(`SELECT COUNT(*) FROM notebooks WHERE user_id = ?`, userID).Scan(&nbCount); err != nil {
		return User{}, err
	}
	if nbCount == 0 {
		nbID := newID("nb")
		pageID := newID("pg")
		if _, err := tx.Exec(
			`INSERT INTO notebooks (id, user_id, title, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
			nbID, userID, "My Notebook", "#38bdf8", now, now,
		); err != nil {
			return User{}, err
		}
		if _, err := tx.Exec(
			`INSERT INTO pages (id, notebook_id, title, sort_order, bg_type, camera_json, pinned, element_count, thumbnail_svg, updated_at) VALUES (?, ?, ?, 0, 'dots', '{"x":0,"y":0,"zoom":1}', 0, 0, '', ?)`,
			pageID, nbID, "Page 1", now,
		); err != nil {
			return User{}, err
		}
	}

	if err := tx.Commit(); err != nil {
		return User{}, err
	}

	return User{
		ID:          userID,
		Email:       normEmail,
		Name:        trimName,
		Settings:    json.RawMessage(settingsStr),
		CreatedAt:   now,
		UpdatedAt:   now,
		LastLoginAt: now,
	}, nil
}

func (s *Store) AuthenticateUser(email, password string) (User, error) {
	normEmail := normalizeEmail(email)
	var u User
	var pwHash, settingsStr string
	err := s.db.QueryRow(`
		SELECT id, email, name, password_hash, settings_json, created_at, updated_at, last_login_at
		FROM users
		WHERE email = ? COLLATE NOCASE
	`, normEmail).Scan(&u.ID, &u.Email, &u.Name, &pwHash, &settingsStr, &u.CreatedAt, &u.UpdatedAt, &u.LastLoginAt)
	if errors.Is(err, sql.ErrNoRows) {
		return User{}, ErrInvalidCredentials
	}
	if err != nil {
		return User{}, err
	}
	if !VerifyPassword(password, pwHash) {
		return User{}, ErrInvalidCredentials
	}
	now := time.Now().UnixMilli()
	_, _ = s.db.Exec(`UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?`, now, now, u.ID)
	u.LastLoginAt = now
	u.UpdatedAt = now
	u.Settings = json.RawMessage(normalizeSettingsJSON(json.RawMessage(settingsStr)))
	return u, nil
}

func (s *Store) GetUserByID(id string) (User, error) {
	var u User
	var settingsStr string
	err := s.db.QueryRow(`
		SELECT id, email, name, settings_json, created_at, updated_at, last_login_at
		FROM users
		WHERE id = ?
	`, id).Scan(&u.ID, &u.Email, &u.Name, &settingsStr, &u.CreatedAt, &u.UpdatedAt, &u.LastLoginAt)
	if errors.Is(err, sql.ErrNoRows) {
		return User{}, ErrNotFound
	}
	if err != nil {
		return User{}, err
	}
	u.Settings = json.RawMessage(normalizeSettingsJSON(json.RawMessage(settingsStr)))
	return u, nil
}

func (s *Store) UpdateUserProfile(userID string, name *string, settingsJSON json.RawMessage) (User, error) {
	now := time.Now().UnixMilli()
	setClauses := []string{"updated_at = ?"}
	args := []any{now}
	if name != nil {
		trimmed := strings.TrimSpace(*name)
		if trimmed != "" {
			setClauses = append(setClauses, "name = ?")
			args = append(args, trimmed)
		}
	}
	if len(settingsJSON) > 0 && strings.TrimSpace(string(settingsJSON)) != "null" {
		setClauses = append(setClauses, "settings_json = ?")
		args = append(args, normalizeSettingsJSON(settingsJSON))
	}
	args = append(args, userID)

	res, err := s.db.Exec(
		fmt.Sprintf(`UPDATE users SET %s WHERE id = ?`, strings.Join(setClauses, ", ")),
		args...,
	)
	if err != nil {
		return User{}, err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return User{}, ErrNotFound
	}
	return s.GetUserByID(userID)
}

func (s *Store) UpdateUserPassword(userID, currentPassword, newPassword string) error {
	var pwHash string
	err := s.db.QueryRow(`SELECT password_hash FROM users WHERE id = ?`, userID).Scan(&pwHash)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	if !VerifyPassword(currentPassword, pwHash) {
		return ErrInvalidCredentials
	}
	newHash, err := HashPassword(newPassword)
	if err != nil {
		return err
	}
	now := time.Now().UnixMilli()
	_, err = s.db.Exec(`UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`, newHash, now, userID)
	return err
}

func (s *Store) CreateSession(userID, userAgent string, ttl time.Duration) (string, SessionInfo, error) {
	now := time.Now().UnixMilli()
	expiresAt := now + ttl.Milliseconds()
	_, _ = s.db.Exec(`DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?`, userID, now)

	rawToken, tokenHash, err := generateSessionToken()
	if err != nil {
		return "", SessionInfo{}, err
	}
	sessID := newID("sess")
	ua := strings.TrimSpace(userAgent)
	if len(ua) > 512 {
		ua = ua[:512]
	}

	if _, err := s.db.Exec(`
		INSERT INTO sessions (id, user_id, token_hash, user_agent, created_at, last_seen_at, expires_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)
	`, sessID, userID, tokenHash, ua, now, now, expiresAt); err != nil {
		return "", SessionInfo{}, err
	}

	return rawToken, SessionInfo{
		ID:         sessID,
		UserID:     userID,
		UserAgent:  ua,
		CreatedAt:  now,
		LastSeenAt: now,
		ExpiresAt:  expiresAt,
		Current:    true,
	}, nil
}

func (s *Store) GetSessionUser(rawToken string) (User, SessionInfo, error) {
	if rawToken == "" {
		return User{}, SessionInfo{}, ErrUnauthorized
	}
	now := time.Now().UnixMilli()
	tokenHash := hashToken(rawToken)

	var u User
	var settingsStr string
	var sess SessionInfo
	err := s.db.QueryRow(`
		SELECT
			u.id, u.email, u.name, u.settings_json, u.created_at, u.updated_at, u.last_login_at,
			s.id, s.user_id, s.user_agent, s.created_at, s.last_seen_at, s.expires_at
		FROM sessions s
		JOIN users u ON u.id = s.user_id
		WHERE s.token_hash = ?
	`, tokenHash).Scan(
		&u.ID, &u.Email, &u.Name, &settingsStr, &u.CreatedAt, &u.UpdatedAt, &u.LastLoginAt,
		&sess.ID, &sess.UserID, &sess.UserAgent, &sess.CreatedAt, &sess.LastSeenAt, &sess.ExpiresAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return User{}, SessionInfo{}, ErrUnauthorized
	}
	if err != nil {
		return User{}, SessionInfo{}, err
	}
	if sess.ExpiresAt <= now {
		_, _ = s.db.Exec(`DELETE FROM sessions WHERE id = ?`, sess.ID)
		return User{}, SessionInfo{}, ErrUnauthorized
	}
	if now-sess.LastSeenAt >= sessionTouchAge.Milliseconds() {
		_, _ = s.db.Exec(`UPDATE sessions SET last_seen_at = ? WHERE id = ?`, now, sess.ID)
		sess.LastSeenAt = now
	}
	sess.Current = true
	u.Settings = json.RawMessage(normalizeSettingsJSON(json.RawMessage(settingsStr)))
	return u, sess, nil
}

func (s *Store) ListUserSessions(userID, currentSessionID string) ([]SessionInfo, error) {
	now := time.Now().UnixMilli()
	rows, err := s.db.Query(`
		SELECT id, user_id, user_agent, created_at, last_seen_at, expires_at
		FROM sessions
		WHERE user_id = ? AND expires_at > ?
		ORDER BY last_seen_at DESC
	`, userID, now)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	sessions := []SessionInfo{}
	for rows.Next() {
		var sess SessionInfo
		if err := rows.Scan(&sess.ID, &sess.UserID, &sess.UserAgent, &sess.CreatedAt, &sess.LastSeenAt, &sess.ExpiresAt); err != nil {
			return nil, err
		}
		sess.Current = sess.ID == currentSessionID
		sessions = append(sessions, sess)
	}
	return sessions, rows.Err()
}

func (s *Store) DeleteSession(rawToken string) error {
	if rawToken == "" {
		return nil
	}
	_, err := s.db.Exec(`DELETE FROM sessions WHERE token_hash = ?`, hashToken(rawToken))
	return err
}

func (s *Store) DeleteSessionByID(userID, sessionID string) error {
	res, err := s.db.Exec(`DELETE FROM sessions WHERE id = ? AND user_id = ?`, sessionID, userID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) DeleteOtherSessions(userID, keepSessionID string) error {
	_, err := s.db.Exec(`DELETE FROM sessions WHERE user_id = ? AND id != ?`, userID, keepSessionID)
	return err
}

func (s *Store) DeleteAllUserSessions(userID string) error {
	_, err := s.db.Exec(`DELETE FROM sessions WHERE user_id = ?`, userID)
	return err
}

func (s *Store) PruneExpiredSessions() (int64, error) {
	now := time.Now().UnixMilli()
	res, err := s.db.Exec(`DELETE FROM sessions WHERE expires_at <= ?`, now)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}
