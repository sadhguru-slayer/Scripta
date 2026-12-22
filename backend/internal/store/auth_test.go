package store

import (
	"encoding/json"
	"errors"
	"testing"
	"time"
)

func TestAuthRegisterDuplicateAndLogin(t *testing.T) {
	s, err := Open(":memory:")
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer s.Close()

	u1, err := s.CreateUser("  Alice@Example.COM ", "Alice", "secret123", json.RawMessage(`{"theme":"dark"}`))
	if err != nil {
		t.Fatalf("CreateUser failed: %v", err)
	}
	if u1.Email != "alice@example.com" || u1.Name != "Alice" {
		t.Fatalf("unexpected user fields: %+v", u1)
	}
	if string(u1.Settings) != `{"theme":"dark"}` {
		t.Fatalf("unexpected settings: %s", string(u1.Settings))
	}

	// Case-insensitive duplicate rejected
	if _, err := s.CreateUser("alice@example.com", "Alice 2", "otherpass", nil); !errors.Is(err, ErrEmailTaken) {
		t.Fatalf("expected ErrEmailTaken, got %v", err)
	}

	// Correct login succeeds
	loggedIn, err := s.AuthenticateUser("ALICE@example.com", "secret123")
	if err != nil {
		t.Fatalf("AuthenticateUser failed: %v", err)
	}
	if loggedIn.ID != u1.ID {
		t.Fatalf("expected user ID %s, got %s", u1.ID, loggedIn.ID)
	}

	// Wrong password fails
	if _, err := s.AuthenticateUser("alice@example.com", "wrong"); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("expected ErrInvalidCredentials, got %v", err)
	}

	// Unknown user fails
	if _, err := s.AuthenticateUser("nobody@example.com", "secret123"); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("expected ErrInvalidCredentials for unknown email, got %v", err)
	}

	// Profile & password updates
	newName := "Alice Smith"
	updated, err := s.UpdateUserProfile(u1.ID, &newName, json.RawMessage(`{"theme":"light"}`))
	if err != nil {
		t.Fatalf("UpdateUserProfile failed: %v", err)
	}
	if updated.Name != "Alice Smith" || string(updated.Settings) != `{"theme":"light"}` {
		t.Fatalf("unexpected updated profile: %+v", updated)
	}

	if err := s.UpdateUserPassword(u1.ID, "badcurrent", "newpass123"); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("expected ErrInvalidCredentials for wrong current password, got %v", err)
	}
	if err := s.UpdateUserPassword(u1.ID, "secret123", "newpass123"); err != nil {
		t.Fatalf("UpdateUserPassword failed: %v", err)
	}
	if _, err := s.AuthenticateUser("alice@example.com", "secret123"); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("old password should no longer work, got %v", err)
	}
	if _, err := s.AuthenticateUser("alice@example.com", "newpass123"); err != nil {
		t.Fatalf("new password should work, got %v", err)
	}
}

func TestFirstUserClaimsLegacyNotebooks(t *testing.T) {
	s, err := Open(":memory:")
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer s.Close()

	// Create a legacy notebook with user_id IS NULL
	legacy, err := s.CreateNotebook("Legacy Notes", "#f59e0b")
	if err != nil {
		t.Fatalf("CreateNotebook legacy failed: %v", err)
	}
	el := json.RawMessage(`{"id":"el_leg_1","kind":"stroke","color":"#fff","baseWidth":3,"points":[{"x":0,"y":0},{"x":10,"y":10}],"createdAt":1000}`)
	if err := s.SavePage(legacy.Pages[0].ID, "Old Lecture", "grid", nil, []json.RawMessage{el}, nil); err != nil {
		t.Fatalf("SavePage legacy failed: %v", err)
	}

	// First user claims legacy notebook
	alice, err := s.CreateUser("alice@example.com", "Alice", "password123", nil)
	if err != nil {
		t.Fatalf("CreateUser alice failed: %v", err)
	}
	aliceNBs, err := s.ListNotebooksForUser(alice.ID)
	if err != nil {
		t.Fatalf("ListNotebooksForUser alice failed: %v", err)
	}
	if len(aliceNBs) != 1 || aliceNBs[0].ID != legacy.ID {
		t.Fatalf("expected alice to claim legacy notebook %s, got %+v", legacy.ID, aliceNBs)
	}

	// Second user gets their own isolated default notebook
	bob, err := s.CreateUser("bob@example.com", "Bob", "password123", nil)
	if err != nil {
		t.Fatalf("CreateUser bob failed: %v", err)
	}
	bobNBs, err := s.ListNotebooksForUser(bob.ID)
	if err != nil {
		t.Fatalf("ListNotebooksForUser bob failed: %v", err)
	}
	if len(bobNBs) != 1 || bobNBs[0].ID == legacy.ID {
		t.Fatalf("expected bob to have own notebook, got %+v", bobNBs)
	}
}

func TestSessionLifecycleAndExpiry(t *testing.T) {
	s, err := Open(":memory:")
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer s.Close()

	alice, err := s.CreateUser("alice@example.com", "Alice", "password123", nil)
	if err != nil {
		t.Fatalf("CreateUser alice failed: %v", err)
	}
	bob, err := s.CreateUser("bob@example.com", "Bob", "password123", nil)
	if err != nil {
		t.Fatalf("CreateUser bob failed: %v", err)
	}

	tok1, sess1, err := s.CreateSession(alice.ID, "Chrome/Windows", time.Hour)
	if err != nil {
		t.Fatalf("CreateSession 1 failed: %v", err)
	}
	tok2, sess2, err := s.CreateSession(alice.ID, "Safari/iPhone", time.Hour)
	if err != nil {
		t.Fatalf("CreateSession 2 failed: %v", err)
	}
	tok3, sess3, err := s.CreateSession(alice.ID, "Firefox/Linux", time.Hour)
	if err != nil {
		t.Fatalf("CreateSession 3 failed: %v", err)
	}

	// Lookup valid session
	u, gotSess, err := s.GetSessionUser(tok1)
	if err != nil {
		t.Fatalf("GetSessionUser failed: %v", err)
	}
	if u.ID != alice.ID || gotSess.ID != sess1.ID {
		t.Fatalf("unexpected session user/info: %+v %+v", u, gotSess)
	}

	// Raw token must NOT be stored in DB
	var storedHash string
	if err := s.db.QueryRow(`SELECT token_hash FROM sessions WHERE id = ?`, sess1.ID).Scan(&storedHash); err != nil {
		t.Fatalf("query token_hash failed: %v", err)
	}
	if storedHash == tok1 {
		t.Fatal("raw session token must never be stored in DB")
	}

	// ListUserSessions marks current session properly
	list, err := s.ListUserSessions(alice.ID, sess2.ID)
	if err != nil {
		t.Fatalf("ListUserSessions failed: %v", err)
	}
	if len(list) != 3 {
		t.Fatalf("expected 3 active sessions, got %d", len(list))
	}
	currentCount := 0
	for _, sInfo := range list {
		if sInfo.Current {
			currentCount++
			if sInfo.ID != sess2.ID {
				t.Fatalf("expected sess2 marked current, got %s", sInfo.ID)
			}
		}
	}
	if currentCount != 1 {
		t.Fatalf("expected exactly 1 current session, got %d", currentCount)
	}

	// Cross-user revoke rejected
	if err := s.DeleteSessionByID(bob.ID, sess1.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("expected ErrNotFound on cross-user DeleteSessionByID, got %v", err)
	}

	// Delete single session
	if err := s.DeleteSessionByID(alice.ID, sess3.ID); err != nil {
		t.Fatalf("DeleteSessionByID failed: %v", err)
	}
	if _, _, err := s.GetSessionUser(tok3); !errors.Is(err, ErrUnauthorized) {
		t.Fatalf("expected ErrUnauthorized after revoke, got %v", err)
	}

	// DeleteOtherSessions keeps sess1, revokes sess2
	if err := s.DeleteOtherSessions(alice.ID, sess1.ID); err != nil {
		t.Fatalf("DeleteOtherSessions failed: %v", err)
	}
	if _, _, err := s.GetSessionUser(tok2); !errors.Is(err, ErrUnauthorized) {
		t.Fatalf("expected sess2 revoked, got %v", err)
	}
	if _, _, err := s.GetSessionUser(tok1); err != nil {
		t.Fatalf("expected sess1 still active, got %v", err)
	}

	// DeleteAllUserSessions
	if err := s.DeleteAllUserSessions(alice.ID); err != nil {
		t.Fatalf("DeleteAllUserSessions failed: %v", err)
	}
	if _, _, err := s.GetSessionUser(tok1); !errors.Is(err, ErrUnauthorized) {
		t.Fatalf("expected sess1 revoked after DeleteAllUserSessions, got %v", err)
	}

	// Expired session rejected & pruned
	expTok, expSess, err := s.CreateSession(bob.ID, "OldBrowser", time.Hour)
	if err != nil {
		t.Fatalf("CreateSession expired test failed: %v", err)
	}
	if _, err := s.db.Exec(`UPDATE sessions SET expires_at = ? WHERE id = ?`, time.Now().Add(-time.Minute).UnixMilli(), expSess.ID); err != nil {
		t.Fatalf("backdate expires_at failed: %v", err)
	}
	pruned, err := s.PruneExpiredSessions()
	if err != nil {
		t.Fatalf("PruneExpiredSessions failed: %v", err)
	}
	if pruned != 1 {
		t.Fatalf("expected 1 pruned session, got %d", pruned)
	}
	if _, _, err := s.GetSessionUser(expTok); !errors.Is(err, ErrUnauthorized) {
		t.Fatalf("expected expired session rejected, got %v", err)
	}
}

func TestCrossUserWorkspaceIsolation(t *testing.T) {
	s, err := Open(":memory:")
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer s.Close()

	alice, err := s.CreateUser("alice@example.com", "Alice", "password123", nil)
	if err != nil {
		t.Fatalf("CreateUser alice failed: %v", err)
	}
	bob, err := s.CreateUser("bob@example.com", "Bob", "password123", nil)
	if err != nil {
		t.Fatalf("CreateUser bob failed: %v", err)
	}

	aliceNBs, err := s.ListNotebooksForUser(alice.ID)
	if err != nil {
		t.Fatalf("ListNotebooksForUser alice failed: %v", err)
	}
	aliceNBID := aliceNBs[0].ID
	alicePageID := aliceNBs[0].Pages[0].ID

	el := json.RawMessage(`{"id":"s_alice_1","kind":"stroke","color":"#38bdf8","baseWidth":4,"points":[{"x":0,"y":0},{"x":20,"y":20}],"createdAt":1000}`)
	if err := s.SavePageForUser(alice.ID, alicePageID, "Alice Secret", "grid", nil, []json.RawMessage{el}, nil); err != nil {
		t.Fatalf("SavePageForUser alice failed: %v", err)
	}

	// Bob cannot access or mutate Alice's notebook or page
	if _, err := s.GetPageForUser(bob.ID, alicePageID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("bob GetPageForUser should return ErrNotFound, got %v", err)
	}
	if err := s.SavePageForUser(bob.ID, alicePageID, "Hacked", "plain", nil, []json.RawMessage{}, nil); !errors.Is(err, ErrNotFound) {
		t.Fatalf("bob SavePageForUser should return ErrNotFound, got %v", err)
	}
	hackTitle := "Hacked"
	if err := s.UpdatePageMetaForUser(bob.ID, alicePageID, PageMetaUpdate{Title: &hackTitle}); !errors.Is(err, ErrNotFound) {
		t.Fatalf("bob UpdatePageMetaForUser should return ErrNotFound, got %v", err)
	}
	if err := s.DeletePageForUser(bob.ID, alicePageID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("bob DeletePageForUser should return ErrNotFound, got %v", err)
	}
	if _, err := s.CreatePageWithContentForUser(bob.ID, aliceNBID, "Injected", "dots", nil, nil, ""); !errors.Is(err, ErrNotFound) {
		t.Fatalf("bob CreatePageWithContentForUser should return ErrNotFound, got %v", err)
	}
	if err := s.UpdateNotebookMetaForUser(bob.ID, aliceNBID, &hackTitle, nil); !errors.Is(err, ErrNotFound) {
		t.Fatalf("bob UpdateNotebookMetaForUser should return ErrNotFound, got %v", err)
	}
	if err := s.DeleteNotebookForUser(bob.ID, aliceNBID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("bob DeleteNotebookForUser should return ErrNotFound, got %v", err)
	}

	// Verify Alice's data untouched
	alicePage, err := s.GetPageForUser(alice.ID, alicePageID)
	if err != nil {
		t.Fatalf("alice GetPageForUser failed: %v", err)
	}
	if alicePage.Title != "Alice Secret" || alicePage.ElementCount != 1 {
		t.Fatalf("alice page modified unexpectedly: %+v", alicePage)
	}

	// Stats isolation
	aliceStats, _ := s.StatsForUser(alice.ID)
	bobStats, _ := s.StatsForUser(bob.ID)
	if aliceStats.Notebooks != 1 || aliceStats.Pages != 1 || aliceStats.Elements != 1 {
		t.Fatalf("unexpected alice stats: %+v", aliceStats)
	}
	if bobStats.Notebooks != 1 || bobStats.Pages != 1 || bobStats.Elements != 0 {
		t.Fatalf("unexpected bob stats: %+v", bobStats)
	}

	// Export isolation
	aliceExport, err := s.ExportAllForUser(alice.ID)
	if err != nil {
		t.Fatalf("ExportAllForUser alice failed: %v", err)
	}
	bobExport, err := s.ExportAllForUser(bob.ID)
	if err != nil {
		t.Fatalf("ExportAllForUser bob failed: %v", err)
	}
	if len(aliceExport.Notebooks) != 1 || len(aliceExport.Notebooks[0].Pages[0].Elements) != 1 {
		t.Fatalf("unexpected alice export: %+v", aliceExport)
	}
	if len(bobExport.Notebooks) != 1 || len(bobExport.Notebooks[0].Pages[0].Elements) != 0 {
		t.Fatalf("unexpected bob export: %+v", bobExport)
	}
}
