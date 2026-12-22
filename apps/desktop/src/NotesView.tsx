import { useCallback, useEffect, useMemo, useState } from 'react';
import { assetUrl } from './assets';
import {
  createNotebookApi,
  createPageApi,
  deleteNotebookApi,
  deletePageApi,
  downloadWorkspaceBackup,
  fetchNotebooks,
  fetchPageApi,
  fetchWorkspaceStats,
  generatePageThumbnailSvg,
  patchPageMetaApi,
  updateNotebookApi,
  type NotebookSummary,
  type PageSummary,
  type WorkspaceStats,
} from './api';
import { PageThumbnail } from './PageThumbnail';
import { PAGE_TEMPLATES, type PageTemplate } from './templates';
import type { ToastItem } from './ToastHost';

export type { PageSummary, NotebookSummary };

const NB_COLORS = ['#38bdf8', '#34d399', '#a78bfa', '#fbbf24', '#fb7185'];

interface NotesViewProps {
  onOpenPage: (pageId: string) => void;
  onOpenLanding: () => void;
  onConnectPhone?: () => void;
  phoneConnected?: boolean;
  onOpenPalette?: () => void;
  onToast?: (toast: Omit<ToastItem, 'id'>, durationMs?: number) => string;
  authUser?: { name: string; email: string } | null;
  onOpenAccount?: () => void;
  onSignOut?: () => void;
}

function formatRelativeTime(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(ts).toLocaleDateString();
}

export function NotesView({
  onOpenPage,
  onOpenLanding,
  onConnectPhone,
  phoneConnected = false,
  onOpenPalette,
  onToast,
  authUser,
  onOpenAccount,
}: NotesViewProps) {
  const [notebooks, setNotebooks] = useState<NotebookSummary[]>([]);
  const [stats, setStats] = useState<WorkspaceStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newNbTitle, setNewNbTitle] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [editing, setEditing] = useState<{ kind: 'notebook' | 'page'; id: string; value: string } | null>(null);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nbs, st] = await Promise.all([fetchNotebooks(), fetchWorkspaceStats()]);
      setNotebooks(nbs);
      setStats(st);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load notebooks');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const createNotebook = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newNbTitle.trim() || 'Untitled Notebook';
    const nextColor = NB_COLORS[notebooks.length % NB_COLORS.length];
    try {
      await createNotebookApi(title, nextColor);
      setNewNbTitle('');
      await loadWorkspace();
      onToast?.({ message: `Created "${title}"`, tone: 'success' }, 2800);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create failed');
    }
  };

  const cycleNotebookColor = async (nb: NotebookSummary) => {
    const idx = NB_COLORS.indexOf(nb.color);
    const next = NB_COLORS[(idx + 1) % NB_COLORS.length];
    try {
      await updateNotebookApi(nb.id, { color: next });
      setNotebooks((prev) => prev.map((item) => (item.id === nb.id ? { ...item, color: next } : item)));
    } catch { /* ignore */ }
  };

  const createPage = async (notebookId: string) => {
    try {
      const pg = await createPageApi(notebookId);
      onOpenPage(pg.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create page failed');
    }
  };

  const createFromTemplate = async (tpl: PageTemplate) => {
    try {
      let targetNbId = notebooks[0]?.id;
      if (!targetNbId) {
        const nb = await createNotebookApi('My Notebook', '#38bdf8');
        targetNbId = nb.id;
      }
      const elements = tpl.build();
      const thumb = elements.length > 0 ? generatePageThumbnailSvg(elements) : '';
      const pg = await createPageApi(targetNbId, {
        title: tpl.name,
        bgType: tpl.bgType,
        elements,
        thumbnailSvg: thumb,
      });
      onOpenPage(pg.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create from template');
    }
  };

  const togglePin = async (pg: PageSummary) => {
    const next = !pg.pinned;
    setNotebooks((prev) =>
      prev.map((nb) =>
        nb.id === pg.notebookId
          ? {
              ...nb,
              pages: nb.pages.map((p) => (p.id === pg.id ? { ...p, pinned: next } : p)),
            }
          : nb,
      ),
    );
    try {
      await patchPageMetaApi(pg.id, { pinned: next });
      await loadWorkspace();
    } catch {
      await loadWorkspace();
    }
  };

  const commitRename = async () => {
    if (!editing) return;
    const trimmed = editing.value.trim();
    const { kind, id } = editing;
    setEditing(null);
    if (!trimmed) return;
    try {
      if (kind === 'notebook') await updateNotebookApi(id, { title: trimmed });
      else await patchPageMetaApi(id, { title: trimmed });
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rename failed');
    }
  };

  const deleteNotebook = async (nb: NotebookSummary) => {
    try {
      await deleteNotebookApi(nb.id);
      await loadWorkspace();
      onToast?.({ message: `Deleted notebook "${nb.title}"`, tone: 'warning' }, 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const deletePageWithUndo = async (pg: PageSummary) => {
    // Snapshot page content first so Undo restores every single stroke!
    let snapshot: Awaited<ReturnType<typeof fetchPageApi>> | null = null;
    try {
      snapshot = await fetchPageApi(pg.id);
    } catch { /* fallback */ }

    try {
      await deletePageApi(pg.id);
      await loadWorkspace();
      if (snapshot && onToast) {
        const snap = snapshot;
        onToast(
          {
            message: `Deleted "${pg.title}"`,
            tone: 'warning',
            actionLabel: 'Undo',
            onAction: () => {
              void createPageApi(snap.notebookId, {
                title: snap.title,
                bgType: snap.bgType,
                camera: snap.camera,
                elements: snap.elements,
                thumbnailSvg: snap.thumbnailSvg,
              })
                .then(() => loadWorkspace())
                .catch(() => setError('Could not restore page'));
            },
          },
          6000,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleBackup = async () => {
    try {
      await downloadWorkspaceBackup();
      onToast?.({ message: 'Full JSON backup downloaded', tone: 'success' }, 3200);
    } catch {
      onToast?.({ message: 'Backup failed', tone: 'danger' }, 3500);
    }
  };

  const allPagesWithNb = useMemo(() => {
    const out: { page: PageSummary; nb: NotebookSummary }[] = [];
    for (const nb of notebooks) {
      for (const page of nb.pages) out.push({ page, nb });
    }
    return out;
  }, [notebooks]);

  const latestActive = useMemo(() => {
    if (allPagesWithNb.length === 0) return null;
    const withContent = allPagesWithNb.filter((x) => x.page.elementCount > 0);
    const pool = withContent.length > 0 ? withContent : allPagesWithNb;
    return [...pool].sort((a, b) => b.page.updatedAt - a.page.updatedAt)[0];
  }, [allPagesWithNb]);

  const pinnedPages = useMemo(
    () => allPagesWithNb.filter((x) => x.page.pinned),
    [allPagesWithNb],
  );

  const filteredNotebooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return notebooks;
    return notebooks
      .map((nb) => {
        const nbMatch = nb.title.toLowerCase().includes(q);
        const matchingPages = nb.pages.filter((p) => p.title.toLowerCase().includes(q));
        if (nbMatch) return nb;
        if (matchingPages.length > 0) return { ...nb, pages: matchingPages };
        return null;
      })
      .filter((nb): nb is NotebookSummary => nb !== null);
  }, [notebooks, searchQuery]);

  const totalPages = allPagesWithNb.length;
  const totalElements = useMemo(
    () => allPagesWithNb.reduce((sum, x) => sum + x.page.elementCount, 0),
    [allPagesWithNb],
  );

  return (
    <div style={wrap}>
      <header style={header}>
        <div style={headerInner}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button onClick={onOpenLanding} style={brandBtn} title="Welcome page">
              <img src={assetUrl('logo.png')} alt="" width={28} height={28} style={{ borderRadius: 8 }} />
              <span style={{ fontWeight: 700, fontSize: 16, letterSpacing: 0.2 }}>Scripta</span>
              <span style={workspaceTag}>Studio</span>
            </button>
          </div>

          <div style={headerControls}>
            <div style={searchWrap}>
              <SearchIcon />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search pages..."
                style={searchInput}
                aria-label="Search notebooks and pages"
              />
              {onOpenPalette && (
                <button
                  onClick={onOpenPalette}
                  title="Quick switcher (Ctrl+K)"
                  style={kbdBtn}
                >
                  ⌘K
                </button>
              )}
            </div>

            {onConnectPhone && (
              <button
                onClick={onConnectPhone}
                className="sc-phone-btn"
                data-connected={phoneConnected}
                style={{ height: 36 }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <rect width="14" height="20" x="5" y="2" rx="2" ry="2" />
                  <path d="M12 18h.01" />
                </svg>
                <span>{phoneConnected ? 'Phone Live' : 'Connect Phone'}</span>
                <span
                  className={`sc-live-dot ${phoneConnected ? 'sc-pulse' : ''}`}
                  style={{ background: phoneConnected ? '#34d399' : '#bae6fd' }}
                />
              </button>
            )}

            <button
              onClick={() => void handleBackup()}
              className="sc-btn"
              style={secondaryBtn}
              title="Download full SQLite backup as JSON"
            >
              Backup
            </button>

            <form onSubmit={createNotebook} style={{ display: 'flex', gap: 6 }}>
              <input
                value={newNbTitle}
                onChange={(e) => setNewNbTitle(e.target.value)}
                placeholder="New notebook..."
                style={inputStyle}
              />
              <button type="submit" className="sc-btn" style={primaryBtn}>
                + Notebook
              </button>
            </form>

            {authUser && (
              <button
                type="button"
                onClick={onOpenAccount}
                className="sc-user-chip"
                title={`${authUser.name} (${authUser.email}) — Account & Settings`}
                aria-label="Open account settings"
              >
                <span className="sc-user-avatar">
                  {(authUser.name || authUser.email || '?').trim().charAt(0).toUpperCase()}
                </span>
                <span style={{ maxWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {authUser.name || authUser.email.split('@')[0]}
                </span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main style={main}>
        {error && <div style={errBox}>{error}</div>}

        {/* ── Resume Hero + Weekly Momentum Strip ── */}
        {!loading && latestActive && !searchQuery.trim() && (
          <section className="sc-hero-grid" style={heroGrid}>
            <div
              onClick={() => onOpenPage(latestActive.page.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => { if (e.key === 'Enter') onOpenPage(latestActive.page.id); }}
              className="sc-page-card sc-resume-card"
              style={resumeCard}
            >
              <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={resumeEyebrow}>CONTINUE WHERE YOU LEFT OFF</span>
                  <span style={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: latestActive.nb.color || '#38bdf8',
                    background: `${latestActive.nb.color || '#38bdf8'}18`,
                    border: `1px solid ${latestActive.nb.color || '#38bdf8'}44`,
                    borderRadius: 999,
                    padding: '1px 8px',
                  }}>
                    {latestActive.nb.title}
                  </span>
                </div>
                <div>
                  <h1 style={resumeTitle}>{latestActive.page.title}</h1>
                  <p style={resumeMeta}>
                    {latestActive.page.elementCount > 0
                      ? `${latestActive.page.elementCount} strokes & shapes saved in SQLite`
                      : 'Fresh canvas waiting for your first sketch'}
                    {' · '}Updated {formatRelativeTime(latestActive.page.updatedAt)}
                  </p>
                </div>
                <div>
                  <span style={resumeCta}>Resume sketching →</span>
                </div>
              </div>
              <div className="sc-resume-preview" style={resumePreviewWrap}>
                <PageThumbnail
                  bgType={latestActive.page.bgType}
                  thumbnailSvg={latestActive.page.thumbnailSvg}
                  elementCount={latestActive.page.elementCount}
                  height={146}
                  accent={latestActive.nb.color}
                />
              </div>
            </div>

            <div style={momentumCard}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={resumeEyebrow}>THIS WEEK</span>
                <span style={{ fontSize: 11, color: '#34d399', fontWeight: 600 }}>SQLite Synced</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 4 }}>
                <span style={{ fontSize: 28, fontWeight: 800, letterSpacing: -0.8, color: '#f8fafc' }}>
                  {stats?.activeDaysLast7 ?? (totalElements > 0 ? 1 : 0)}
                </span>
                <span style={{ fontSize: 12.5, color: '#94a3b8' }}>active days / 7</span>
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                {(stats?.daysActive ?? [false, false, false, false, false, false, totalElements > 0]).map((active, i) => (
                  <div
                    key={i}
                    title={i === 6 ? 'Today' : `${6 - i}d ago`}
                    style={{
                      flex: 1,
                      height: 8,
                      borderRadius: 99,
                      background: active
                        ? 'linear-gradient(90deg, #38bdf8, #34d399)'
                        : 'rgba(51, 65, 85, 0.65)',
                      boxShadow: active ? '0 0 10px rgba(56, 189, 248, 0.35)' : 'none',
                    }}
                  />
                ))}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 11.5, color: '#94a3b8' }}>
                <span>{notebooks.length} notebooks · {totalPages} pages</span>
                <span style={{ color: '#bae6fd', fontWeight: 600 }}>{stats?.elements ?? totalElements} strokes</span>
              </div>
            </div>
          </section>
        )}

        {/* ── Quick-Start Templates ── */}
        {!loading && !searchQuery.trim() && (
          <section style={{ marginBottom: 24 }}>
            <div style={sectionHeaderRow}>
              <h2 style={sectionLabel}>Quick Start</h2>
              <span style={{ fontSize: 11.5, color: '#64748b' }}>Launch a structured board in one click</span>
            </div>
            <div style={templateGrid}>
              {PAGE_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  onClick={() => void createFromTemplate(tpl)}
                  className="sc-template-card"
                  style={templateCard}
                >
                  <span style={{ width: 10, height: 10, borderRadius: '50%', background: tpl.accent, boxShadow: `0 0 10px ${tpl.accent}99`, flexShrink: 0 }} />
                  <div style={{ textAlign: 'left', minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: '#f1f5f9' }}>{tpl.name}</div>
                    <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>{tpl.description}</div>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* ── Pinned Pages ── */}
        {!loading && pinnedPages.length > 0 && !searchQuery.trim() && (
          <section style={{ marginBottom: 24 }}>
            <div style={sectionHeaderRow}>
              <h2 style={sectionLabel}>Pinned</h2>
            </div>
            <div style={pageGrid}>
              {pinnedPages.map(({ page: pg, nb }) => (
                <div key={pg.id} className="sc-page-card" style={{ ...pageCard, borderColor: 'rgba(251, 191, 36, 0.35)' }}>
                  <div onClick={() => onOpenPage(pg.id)} style={{ cursor: 'pointer' }}>
                    <PageThumbnail
                      bgType={pg.bgType}
                      thumbnailSvg={pg.thumbnailSvg}
                      elementCount={pg.elementCount}
                      accent={nb.color}
                    />
                  </div>
                  <div style={pageFooter}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={pageTitle} onClick={() => onOpenPage(pg.id)}>{pg.title}</div>
                      <div style={pageMeta}>{nb.title} · {formatRelativeTime(pg.updatedAt)}</div>
                    </div>
                    <button
                      onClick={() => void togglePin(pg)}
                      style={{ ...iconActionBtn, color: '#fbbf24', borderColor: 'rgba(251,191,36,0.35)' }}
                      title="Unpin page"
                      aria-label={`Unpin ${pg.title}`}
                    >
                      <StarIcon filled />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ── Notebooks ── */}
        {loading ? (
          <div style={emptyState}>Loading your workspace...</div>
        ) : filteredNotebooks.length === 0 ? (
          <div style={emptyState}>
            {searchQuery.trim()
              ? 'No notebooks or pages match your search.'
              : 'No notebooks yet. Create one above to get started.'}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            {filteredNotebooks.map((nb) => {
              const isEditingNb = editing?.kind === 'notebook' && editing.id === nb.id;
              const accent = nb.color || '#38bdf8';
              return (
                <section key={nb.id} style={nbSection}>
                  <div style={nbHeader}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <button
                        onClick={() => void cycleNotebookColor(nb)}
                        title="Click to change notebook color"
                        aria-label={`Change color for ${nb.title}`}
                        style={{
                          ...nbIconBadge,
                          background: `${accent}1e`,
                          border: `1px solid ${accent}55`,
                          color: accent,
                          cursor: 'pointer',
                        }}
                      >
                        <NotebookIcon />
                      </button>
                      {isEditingNb ? (
                        <input
                          autoFocus
                          value={editing.value}
                          onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                          onBlur={() => void commitRename()}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void commitRename();
                            } else if (e.key === 'Escape') {
                              setEditing(null);
                            }
                          }}
                          style={inlineRenameInput}
                        />
                      ) : (
                        <h2
                          style={nbTitle}
                          onDoubleClick={() => setEditing({ kind: 'notebook', id: nb.id, value: nb.title })}
                          title="Double-click to rename"
                        >
                          {nb.title}
                        </h2>
                      )}
                      <span style={countPill}>{nb.pages.length}</span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <button
                        onClick={() => setEditing({ kind: 'notebook', id: nb.id, value: nb.title })}
                        className="sc-btn"
                        style={iconActionBtn}
                        title="Rename notebook"
                        aria-label={`Rename ${nb.title}`}
                      >
                        <PencilIcon />
                      </button>
                      <button onClick={() => void createPage(nb.id)} className="sc-btn" style={secondaryBtn}>
                        + Page
                      </button>
                      <button
                        onClick={() => void deleteNotebook(nb)}
                        className="sc-btn"
                        style={dangerIconBtn}
                        title="Delete notebook"
                        aria-label={`Delete ${nb.title}`}
                      >
                        <TrashIcon />
                      </button>
                    </div>
                  </div>

                  {nb.pages.length === 0 ? (
                    <div style={emptyPagesRow}>
                      <span>No pages in this notebook yet.</span>
                      <button onClick={() => void createPage(nb.id)} style={linkBtn}>
                        Create first page
                      </button>
                    </div>
                  ) : (
                    <div style={pageGrid}>
                      {nb.pages.map((pg) => {
                        const isEditingPg = editing?.kind === 'page' && editing.id === pg.id;
                        return (
                          <div key={pg.id} className="sc-page-card" style={pageCard}>
                            <div
                              onClick={() => {
                                if (!isEditingPg) onOpenPage(pg.id);
                              }}
                              style={{ cursor: 'pointer' }}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && !isEditingPg) onOpenPage(pg.id);
                              }}
                            >
                              <PageThumbnail
                                bgType={pg.bgType}
                                thumbnailSvg={pg.thumbnailSvg}
                                elementCount={pg.elementCount}
                                accent={accent}
                              />
                            </div>

                            <div style={pageFooter}>
                              <div style={{ minWidth: 0, flex: 1 }}>
                                {isEditingPg ? (
                                  <input
                                    autoFocus
                                    value={editing.value}
                                    onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                                    onBlur={() => void commitRename()}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        void commitRename();
                                      } else if (e.key === 'Escape') {
                                        setEditing(null);
                                      }
                                    }}
                                    style={inlineRenameInput}
                                  />
                                ) : (
                                  <div
                                    style={pageTitle}
                                    onClick={() => onOpenPage(pg.id)}
                                    onDoubleClick={(e) => {
                                      e.stopPropagation();
                                      setEditing({ kind: 'page', id: pg.id, value: pg.title });
                                    }}
                                    title={`${pg.title} (double-click to rename)`}
                                  >
                                    {pg.title}
                                  </div>
                                )}
                                <div style={pageMeta}>Updated {formatRelativeTime(pg.updatedAt)}</div>
                              </div>

                              <div style={{ display: 'flex', gap: 4 }}>
                                <button
                                  onClick={() => void togglePin(pg)}
                                  className="sc-btn"
                                  style={{
                                    ...iconActionBtn,
                                    color: pg.pinned ? '#fbbf24' : '#64748b',
                                    borderColor: pg.pinned ? 'rgba(251,191,36,0.35)' : 'rgba(148,163,184,0.16)',
                                  }}
                                  title={pg.pinned ? 'Unpin page' : 'Pin page'}
                                  aria-label={pg.pinned ? `Unpin ${pg.title}` : `Pin ${pg.title}`}
                                >
                                  <StarIcon filled={pg.pinned} />
                                </button>
                                <button
                                  onClick={() => setEditing({ kind: 'page', id: pg.id, value: pg.title })}
                                  className="sc-btn"
                                  style={iconActionBtn}
                                  title="Rename page"
                                  aria-label={`Rename ${pg.title}`}
                                >
                                  <PencilIcon />
                                </button>
                                <button
                                  onClick={() => void deletePageWithUndo(pg)}
                                  className="sc-btn"
                                  style={dangerIconBtn}
                                  title="Delete page (undoable)"
                                  aria-label={`Delete ${pg.title}`}
                                >
                                  <TrashIcon />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}

function SearchIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}

function NotebookIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
    </svg>
  );
}

function PencilIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 6h18" />
      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
    </svg>
  );
}

function StarIcon({ filled }: { filled: boolean }) {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  );
}

const wrap: React.CSSProperties = {
  minHeight: '100vh',
  background: 'radial-gradient(circle at 18% 0%, #0f1c36 0%, #040914 55%, #020617 100%)',
  color: '#f8fafc',
  fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
};

const header: React.CSSProperties = {
  position: 'sticky',
  top: 0,
  zIndex: 20,
  background: 'rgba(2, 6, 23, 0.82)',
  backdropFilter: 'blur(16px)',
  borderBottom: '1px solid rgba(148, 163, 184, 0.12)',
};

const headerInner: React.CSSProperties = {
  maxWidth: 1180,
  margin: '0 auto',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: 12,
  padding: '12px 24px',
};

const brandBtn: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 9,
  background: 'transparent',
  border: 'none',
  color: '#f8fafc',
  cursor: 'pointer',
  padding: 0,
};

const workspaceTag: React.CSSProperties = {
  fontSize: 10.5,
  fontWeight: 700,
  color: '#7dd3fc',
  background: 'rgba(56, 189, 248, 0.12)',
  border: '1px solid rgba(56, 189, 248, 0.28)',
  padding: '2px 7px',
  borderRadius: 999,
};

const headerControls: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: 8,
};

const searchWrap: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 7,
  background: 'rgba(15, 23, 42, 0.82)',
  border: '1px solid rgba(148, 163, 184, 0.2)',
  borderRadius: 10,
  padding: '0 8px 0 10px',
  height: 36,
};

const searchInput: React.CSSProperties = {
  background: 'transparent',
  border: 'none',
  color: '#f8fafc',
  fontSize: 13,
  outline: 'none',
  width: 145,
};

const kbdBtn: React.CSSProperties = {
  background: 'rgba(30, 41, 59, 0.9)',
  border: '1px solid rgba(148, 163, 184, 0.22)',
  color: '#94a3b8',
  borderRadius: 6,
  fontSize: 10.5,
  fontWeight: 600,
  padding: '2px 6px',
  cursor: 'pointer',
};

const main: React.CSSProperties = {
  maxWidth: 1180,
  margin: '0 auto',
  padding: '24px 24px 72px',
};

const heroGrid: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 2.2fr) minmax(240px, 1fr)',
  gap: 16,
  marginBottom: 24,
};

const resumeCard: React.CSSProperties = {
  display: 'flex',
  alignItems: 'stretch',
  gap: 20,
  padding: 20,
  borderRadius: 18,
  background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.92), rgba(12, 74, 110, 0.3))',
  border: '1px solid rgba(56, 189, 248, 0.28)',
  boxShadow: '0 18px 42px rgba(2, 6, 23, 0.45)',
  cursor: 'pointer',
  overflow: 'hidden',
};

const resumeEyebrow: React.CSSProperties = {
  fontSize: 10.5,
  fontWeight: 700,
  letterSpacing: 0.7,
  color: '#7dd3fc',
};

const resumeTitle: React.CSSProperties = {
  margin: 0,
  fontSize: 22,
  fontWeight: 700,
  letterSpacing: -0.4,
  color: '#f8fafc',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const resumeMeta: React.CSSProperties = {
  margin: '4px 0 0',
  fontSize: 12.5,
  color: '#94a3b8',
};

const resumeCta: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  fontSize: 12.5,
  fontWeight: 600,
  color: '#e0f2fe',
  background: 'rgba(2, 132, 199, 0.38)',
  border: '1px solid rgba(56, 189, 248, 0.5)',
  borderRadius: 9,
  padding: '6px 12px',
};

const resumePreviewWrap: React.CSSProperties = {
  width: 240,
  flexShrink: 0,
  borderRadius: 12,
  overflow: 'hidden',
  border: '1px solid rgba(148, 163, 184, 0.16)',
};

const momentumCard: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'space-between',
  padding: 20,
  borderRadius: 18,
  background: 'rgba(15, 23, 42, 0.74)',
  border: '1px solid rgba(148, 163, 184, 0.16)',
  boxShadow: '0 14px 32px rgba(2, 6, 23, 0.36)',
};

const sectionHeaderRow: React.CSSProperties = {
  display: 'flex',
  alignItems: 'baseline',
  justifyContent: 'space-between',
  marginBottom: 10,
};

const sectionLabel: React.CSSProperties = {
  margin: 0,
  fontSize: 13.5,
  fontWeight: 700,
  letterSpacing: 0.2,
  color: '#e2e8f0',
};

const templateGrid: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
  gap: 10,
};

const templateCard: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 11,
  padding: '12px 14px',
  borderRadius: 12,
  background: 'rgba(15, 23, 42, 0.65)',
  border: '1px solid rgba(148, 163, 184, 0.16)',
  cursor: 'pointer',
};

const emptyState: React.CSSProperties = {
  padding: 40,
  textAlign: 'center',
  color: '#94a3b8',
  fontSize: 14,
  borderRadius: 16,
  background: 'rgba(15, 23, 42, 0.45)',
  border: '1px dashed rgba(148, 163, 184, 0.2)',
};

const inputStyle: React.CSSProperties = {
  background: 'rgba(15, 23, 42, 0.85)',
  border: '1px solid rgba(148, 163, 184, 0.22)',
  borderRadius: 10,
  padding: '0 12px',
  height: 36,
  color: '#f8fafc',
  fontSize: 13,
  width: 150,
  outline: 'none',
};

const inlineRenameInput: React.CSSProperties = {
  background: '#020617',
  border: '1px solid #38bdf8',
  borderRadius: 7,
  padding: '4px 8px',
  color: '#f8fafc',
  fontSize: 14,
  fontWeight: 600,
  outline: 'none',
  width: '100%',
  maxWidth: 260,
};

const primaryBtn: React.CSSProperties = {
  background: 'linear-gradient(135deg, #0284c7, #0369a1)',
  color: '#fff',
  border: '1px solid rgba(56, 189, 248, 0.5)',
  borderRadius: 10,
  padding: '0 13px',
  height: 36,
  fontSize: 12.5,
  fontWeight: 600,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

const secondaryBtn: React.CSSProperties = {
  background: 'rgba(30, 41, 59, 0.85)',
  color: '#e2e8f0',
  border: '1px solid rgba(148, 163, 184, 0.2)',
  borderRadius: 9,
  padding: '0 11px',
  height: 36,
  fontSize: 12.5,
  fontWeight: 600,
  cursor: 'pointer',
};

const iconActionBtn: React.CSSProperties = {
  width: 28,
  height: 28,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'rgba(30, 41, 59, 0.65)',
  color: '#94a3b8',
  border: '1px solid rgba(148, 163, 184, 0.16)',
  borderRadius: 8,
  cursor: 'pointer',
  padding: 0,
};

const dangerIconBtn: React.CSSProperties = {
  ...iconActionBtn,
  color: '#fda4af',
  border: '1px solid rgba(251, 113, 133, 0.22)',
};

const errBox: React.CSSProperties = {
  background: 'rgba(225, 29, 72, 0.14)',
  border: '1px solid rgba(251, 113, 133, 0.45)',
  color: '#fecdd3',
  padding: '10px 14px',
  borderRadius: 10,
  marginBottom: 18,
  fontSize: 13,
};

const nbSection: React.CSSProperties = {
  background: 'rgba(15, 23, 42, 0.6)',
  border: '1px solid rgba(148, 163, 184, 0.14)',
  borderRadius: 16,
  padding: 18,
  boxShadow: '0 12px 32px rgba(2, 6, 23, 0.35)',
};

const nbHeader: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: 10,
  marginBottom: 14,
};

const nbIconBadge: React.CSSProperties = {
  width: 30,
  height: 30,
  borderRadius: 8,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
};

const nbTitle: React.CSSProperties = {
  margin: 0,
  fontSize: 16,
  fontWeight: 600,
  color: '#f8fafc',
  cursor: 'text',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const countPill: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  color: '#94a3b8',
  background: 'rgba(30, 41, 59, 0.9)',
  border: '1px solid rgba(148, 163, 184, 0.16)',
  borderRadius: 999,
  padding: '1px 8px',
};

const emptyPagesRow: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  color: '#64748b',
  fontSize: 13,
  padding: '8px 2px',
};

const linkBtn: React.CSSProperties = {
  background: 'transparent',
  border: 'none',
  color: '#38bdf8',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
  padding: 0,
};

const pageGrid: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(235px, 1fr))',
  gap: 14,
};

const pageCard: React.CSSProperties = {
  background: 'rgba(2, 6, 23, 0.78)',
  border: '1px solid rgba(148, 163, 184, 0.15)',
  borderRadius: 13,
  overflow: 'hidden',
  display: 'flex',
  flexDirection: 'column',
};

const pageFooter: React.CSSProperties = {
  padding: '10px 12px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
};

const pageTitle: React.CSSProperties = {
  fontSize: 13.5,
  fontWeight: 600,
  color: '#f1f5f9',
  cursor: 'pointer',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const pageMeta: React.CSSProperties = {
  fontSize: 11,
  color: '#64748b',
  marginTop: 2,
};
