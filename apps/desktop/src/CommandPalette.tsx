import { useEffect, useMemo, useState } from 'react';
import { fetchNotebooks, type NotebookSummary } from './api';

interface PaletteAction {
  id: string;
  label: string;
  sublabel?: string;
  group: 'Pages' | 'Actions';
  badge?: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onOpenPage: (pageId: string) => void;
  onOpenNotes: () => void;
  onConnectPhone: () => void;
  onToggleTheme?: () => void;
  onExportPng?: () => void;
  onBackup?: () => void;
}

export function CommandPalette({
  open,
  onClose,
  onOpenPage,
  onOpenNotes,
  onConnectPhone,
  onToggleTheme,
  onExportPng,
  onBackup,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [notebooks, setNotebooks] = useState<NotebookSummary[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIdx(0);
    let cancelled = false;
    void fetchNotebooks()
      .then((list) => {
        if (!cancelled) setNotebooks(list);
      })
      .catch(() => { /* ignore */ });
    return () => { cancelled = true; };
  }, [open]);

  const items = useMemo<PaletteAction[]>(() => {
    const q = query.trim().toLowerCase();
    const out: PaletteAction[] = [];

    for (const nb of notebooks) {
      for (const pg of nb.pages) {
        if (q && !pg.title.toLowerCase().includes(q) && !nb.title.toLowerCase().includes(q)) {
          continue;
        }
        out.push({
          id: `pg:${pg.id}`,
          label: pg.title,
          sublabel: nb.title,
          group: 'Pages',
          badge: pg.elementCount > 0 ? `${pg.elementCount}` : undefined,
          run: () => {
            onClose();
            onOpenPage(pg.id);
          },
        });
      }
    }

    const actions: PaletteAction[] = [
      {
        id: 'act:notes',
        label: 'Go to Notes Workspace',
        sublabel: 'Browse notebooks, previews & templates',
        group: 'Actions',
        run: () => { onClose(); onOpenNotes(); },
      },
      {
        id: 'act:phone',
        label: 'Connect Phone Tablet',
        sublabel: 'Show QR code & pair code',
        group: 'Actions',
        run: () => { onClose(); onConnectPhone(); },
      },
    ];
    if (onToggleTheme) {
      actions.push({
        id: 'act:theme',
        label: 'Toggle Dark / Light Paper',
        sublabel: 'Switch canvas paper theme',
        group: 'Actions',
        run: () => { onClose(); onToggleTheme(); },
      });
    }
    if (onExportPng) {
      actions.push({
        id: 'act:png',
        label: 'Export Current Board as PNG',
        group: 'Actions',
        run: () => { onClose(); onExportPng(); },
      });
    }
    if (onBackup) {
      actions.push({
        id: 'act:backup',
        label: 'Download Full JSON Backup',
        sublabel: 'Save all notebooks & strokes locally',
        group: 'Actions',
        run: () => { onClose(); onBackup(); },
      });
    }

    for (const a of actions) {
      if (!q || a.label.toLowerCase().includes(q) || (a.sublabel?.toLowerCase().includes(q) ?? false)) {
        out.push(a);
      }
    }
    return out.slice(0, 14);
  }, [notebooks, query, onClose, onOpenPage, onOpenNotes, onConnectPhone, onToggleTheme, onExportPng, onBackup]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIdx((i) => (items.length ? (i + 1) % items.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIdx((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
      } else if (e.key === 'Enter' && items[selectedIdx]) {
        e.preventDefault();
        items[selectedIdx].run();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, items, selectedIdx, onClose]);

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Quick switcher"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100,
        background: 'rgba(2, 6, 23, 0.72)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: '12vh',
        paddingLeft: 16,
        paddingRight: 16,
      }}
    >
      <div
        className="sc-pop-in"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 500,
          maxWidth: '100%',
          background: '#0f172a',
          border: '1px solid rgba(148, 163, 184, 0.28)',
          borderRadius: 15,
          overflow: 'hidden',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.65)',
          color: '#f8fafc',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 14px',
            borderBottom: '1px solid rgba(148, 163, 184, 0.14)',
          }}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a page, notebook, or command..."
            style={{
              flex: 1,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              color: '#f8fafc',
              fontSize: 14,
            }}
          />
          <kbd style={{ fontSize: 10, color: '#64748b', border: '1px solid #334155', borderRadius: 5, padding: '2px 6px' }}>
            Esc
          </kbd>
        </div>

        <div style={{ maxHeight: 340, overflowY: 'auto', padding: 8, display: 'flex', flexDirection: 'column', gap: 3 }}>
          {items.length === 0 ? (
            <div style={{ padding: 20, textAlign: 'center', color: '#64748b', fontSize: 13 }}>
              No matches found.
            </div>
          ) : (
            items.map((item, idx) => (
              <button
                key={item.id}
                onClick={item.run}
                onMouseEnter={() => setSelectedIdx(idx)}
                data-selected={idx === selectedIdx}
                className="sc-palette-item"
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '9px 11px',
                  borderRadius: 9,
                  background: 'transparent',
                  border: '1px solid transparent',
                  color: '#f1f5f9',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.label}
                  </div>
                  {item.sublabel && (
                    <div style={{ fontSize: 11, color: '#64748b', marginTop: 1 }}>{item.sublabel}</div>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  {item.badge && (
                    <span style={{ fontSize: 10.5, color: '#7dd3fc', background: 'rgba(56,189,248,0.14)', borderRadius: 6, padding: '1px 6px' }}>
                      {item.badge}
                    </span>
                  )}
                  <span style={{ fontSize: 10, color: '#475569', textTransform: 'uppercase', letterSpacing: 0.4 }}>
                    {item.group}
                  </span>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
