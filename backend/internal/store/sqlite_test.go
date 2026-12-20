package store

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestStoreNotebookPageLifecycle(t *testing.T) {
	s, err := Open(":memory:")
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer s.Close()

	// ListNotebooks auto-creates default notebook + Page 1
	nbs, err := s.ListNotebooks()
	if err != nil {
		t.Fatalf("ListNotebooks failed: %v", err)
	}
	if len(nbs) != 1 || len(nbs[0].Pages) != 1 {
		t.Fatalf("expected 1 default notebook with 1 page, got %+v", nbs)
	}

	pageID := nbs[0].Pages[0].ID
	el := json.RawMessage(`{"id":"s1","kind":"stroke","color":"#38bdf8","baseWidth":4,"points":[{"x":0,"y":0,"p":0.5,"dt":0},{"x":100,"y":50,"p":0.5,"dt":10}],"deviceId":"dev_1","createdAt":1000}`)
	cam := json.RawMessage(`{"x":10,"y":20,"zoom":1.5}`)
	if err := s.SavePage(pageID, "Lecture 1", "grid", cam, []json.RawMessage{el}, nil); err != nil {
		t.Fatalf("SavePage failed: %v", err)
	}

	detail, err := s.GetPage(pageID)
	if err != nil {
		t.Fatalf("GetPage failed: %v", err)
	}
	if detail.Title != "Lecture 1" || detail.BgType != "grid" || len(detail.Elements) != 1 || detail.ElementCount != 1 {
		t.Fatalf("unexpected page detail: %+v", detail)
	}

	// Saving with nil elements must PRESERVE existing elements
	cam2 := json.RawMessage(`{"x":50,"y":60,"zoom":2}`)
	if err := s.SavePage(pageID, "", "lined", cam2, nil, nil); err != nil {
		t.Fatalf("SavePage meta-only failed: %v", err)
	}
	detail2, err := s.GetPage(pageID)
	if err != nil {
		t.Fatalf("GetPage after meta save failed: %v", err)
	}
	if len(detail2.Elements) != 1 || detail2.BgType != "lined" {
		t.Fatalf("expected elements preserved on nil elements save, got %+v", detail2)
	}

	// UpdatePageMeta must pin without deleting elements
	pinned := true
	if err := s.UpdatePageMeta(pageID, PageMetaUpdate{Pinned: &pinned}); err != nil {
		t.Fatalf("UpdatePageMeta failed: %v", err)
	}
	detail3, _ := s.GetPage(pageID)
	if !detail3.Pinned || len(detail3.Elements) != 1 {
		t.Fatalf("expected pinned=true and 1 element preserved, got %+v", detail3)
	}

	// BuildPreviewSVG should produce valid SVG
	svg, err := s.BuildPreviewSVG(pageID)
	if err != nil {
		t.Fatalf("BuildPreviewSVG failed: %v", err)
	}
	if !strings.HasPrefix(svg, "<svg ") || !strings.Contains(svg, "<polyline") {
		t.Fatalf("unexpected svg output: %s", svg)
	}

	// Stats & ExportAll
	stats, err := s.Stats()
	if err != nil {
		t.Fatalf("Stats failed: %v", err)
	}
	if stats.Notebooks != 1 || stats.Pages != 1 || stats.Elements != 1 {
		t.Fatalf("unexpected stats: %+v", stats)
	}
	bundle, err := s.ExportAll()
	if err != nil {
		t.Fatalf("ExportAll failed: %v", err)
	}
	if len(bundle.Notebooks) != 1 || len(bundle.Notebooks[0].Pages[0].Elements) != 1 {
		t.Fatalf("unexpected export bundle: %+v", bundle)
	}

	// CreatePageWithContent works for templates / undo restore
	p2, err := s.CreatePageWithContent(nbs[0].ID, "Lecture 2", "dots", nil, []json.RawMessage{el}, "")
	if err != nil {
		t.Fatalf("CreatePageWithContent failed: %v", err)
	}
	if p2.SortOrder != 1 || p2.ElementCount != 1 {
		t.Fatalf("expected sortOrder 1 and elementCount 1, got %+v", p2)
	}

	if err := s.DeletePage(p2.ID); err != nil {
		t.Fatalf("DeletePage failed: %v", err)
	}
}
