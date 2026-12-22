import {
  isConnectorElement,
  isShapeElement,
  type BackgroundType,
  type BoardElement,
  type Camera,
} from '@scripta/shared';
import type { AppSettings } from './settings';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  createdAt: number;
  lastLoginAt: number;
}

export interface SessionInfo {
  id: string;
  userAgent: string;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
  current: boolean;
}

export interface AuthResponse {
  user: AuthUser;
  settings: Record<string, unknown>;
}

export class UnauthorizedError extends Error {
  constructor(message = 'Authentication required') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string; message?: string };
    if (typeof data?.error === 'string' && data.error.trim()) return data.error;
    if (typeof data?.message === 'string' && data.message.trim()) return data.message;
  } catch {
    // Non-JSON error body
  }
  return `${fallback} (${res.status})`;
}

async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(input, {
    ...init,
    credentials: 'same-origin',
  });
  if (res.status === 401) {
    throw new UnauthorizedError(await readErrorMessage(res, 'Unauthorized'));
  }
  return res;
}

export async function fetchMeApi(): Promise<AuthResponse> {
  const res = await apiFetch('/api/auth/me');
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Failed to check session'));
  return (await res.json()) as AuthResponse;
}

export async function registerApi(payload: {
  email: string;
  name: string;
  password: string;
  settings?: Partial<AppSettings>;
}): Promise<AuthResponse> {
  const res = await apiFetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Registration failed'));
  return (await res.json()) as AuthResponse;
}

export async function loginApi(payload: {
  email: string;
  password: string;
}): Promise<AuthResponse> {
  const res = await apiFetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Sign in failed'));
  return (await res.json()) as AuthResponse;
}

export async function logoutApi(): Promise<void> {
  const res = await apiFetch('/api/auth/logout', { method: 'POST' });
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Sign out failed'));
}

export async function logoutOthersApi(): Promise<void> {
  const res = await apiFetch('/api/auth/logout-others', { method: 'POST' });
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Failed to sign out other devices'));
}

export async function updateProfileApi(payload: {
  name?: string;
  settings?: Partial<AppSettings>;
}): Promise<AuthResponse> {
  const res = await apiFetch('/api/auth/profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Failed to update profile'));
  return (await res.json()) as AuthResponse;
}

export async function changePasswordApi(payload: {
  currentPassword: string;
  newPassword: string;
}): Promise<void> {
  const res = await apiFetch('/api/auth/password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Failed to change password'));
}

export async function fetchSessionsApi(): Promise<SessionInfo[]> {
  const res = await apiFetch('/api/auth/sessions');
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Failed to load sessions'));
  const data = (await res.json()) as { sessions?: SessionInfo[] };
  return Array.isArray(data.sessions) ? data.sessions : [];
}

export async function revokeSessionApi(sessionId: string): Promise<void> {
  const res = await apiFetch(`/api/auth/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(await readErrorMessage(res, 'Failed to revoke session'));
}

export interface PageSummary {
  id: string;
  notebookId: string;
  title: string;
  sortOrder: number;
  bgType: BackgroundType;
  elementCount: number;
  pinned: boolean;
  thumbnailSvg?: string;
  updatedAt: number;
}

export interface NotebookSummary {
  id: string;
  title: string;
  color: string;
  createdAt: number;
  updatedAt: number;
  pages: PageSummary[];
}

export interface PageDetail {
  id: string;
  notebookId: string;
  title: string;
  bgType: BackgroundType;
  pinned: boolean;
  camera: Camera;
  elements: BoardElement[];
  elementCount: number;
  thumbnailSvg?: string;
  updatedAt: number;
}

export interface WorkspaceStats {
  notebooks: number;
  pages: number;
  elements: number;
  activeDaysLast7: number;
  updatedToday: number;
  daysActive: boolean[];
}

export async function fetchNotebooks(): Promise<NotebookSummary[]> {
  const res = await apiFetch('/api/notebooks');
  if (!res.ok) throw new Error(`Failed to load notebooks (${res.status})`);
  const data = await res.json();
  return (data.notebooks || []) as NotebookSummary[];
}

export async function fetchWorkspaceStats(): Promise<WorkspaceStats | null> {
  try {
    const res = await apiFetch('/api/workspace/stats');
    if (!res.ok) return null;
    return (await res.json()) as WorkspaceStats;
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    return null;
  }
}

export async function createNotebookApi(title: string, color?: string): Promise<NotebookSummary> {
  const res = await apiFetch('/api/notebooks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, color }),
  });
  if (!res.ok) throw new Error(`Failed to create notebook (${res.status})`);
  return (await res.json()) as NotebookSummary;
}

export async function updateNotebookApi(
  id: string,
  patch: { title?: string; color?: string },
): Promise<void> {
  const res = await apiFetch(`/api/notebooks/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error(`Failed to update notebook (${res.status})`);
}

export async function deleteNotebookApi(id: string): Promise<void> {
  const res = await apiFetch(`/api/notebooks/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(`Failed to delete notebook (${res.status})`);
}

export async function createPageApi(
  notebookId: string,
  opts?: {
    title?: string;
    bgType?: BackgroundType;
    camera?: Camera;
    elements?: BoardElement[];
    thumbnailSvg?: string;
  },
): Promise<PageSummary> {
  const res = await apiFetch(`/api/notebooks/${encodeURIComponent(notebookId)}/pages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(opts || {}),
  });
  if (!res.ok) throw new Error(`Failed to create page (${res.status})`);
  return (await res.json()) as PageSummary;
}

export async function fetchPageApi(pageId: string): Promise<PageDetail> {
  const res = await apiFetch(`/api/pages/${encodeURIComponent(pageId)}`);
  if (!res.ok) throw new Error(`Failed to load page (${res.status})`);
  return (await res.json()) as PageDetail;
}

export async function savePageFullApi(
  pageId: string,
  payload: {
    title?: string;
    bgType: BackgroundType;
    camera: Camera;
    elements: BoardElement[];
    thumbnailSvg?: string;
  },
  keepalive = false,
): Promise<void> {
  const res = await apiFetch(`/api/pages/${encodeURIComponent(pageId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    keepalive,
  });
  if (!res.ok) throw new Error(`Save failed (${res.status})`);
}

export async function patchPageMetaApi(
  pageId: string,
  patch: {
    title?: string;
    bgType?: BackgroundType;
    camera?: Camera;
    pinned?: boolean;
    thumbnailSvg?: string;
  },
  keepalive = false,
): Promise<void> {
  const res = await apiFetch(`/api/pages/${encodeURIComponent(pageId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
    keepalive,
  });
  if (!res.ok) throw new Error(`Update failed (${res.status})`);
}

export async function deletePageApi(pageId: string): Promise<void> {
  const res = await apiFetch(`/api/pages/${encodeURIComponent(pageId)}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(`Delete failed (${res.status})`);
}

export async function downloadWorkspaceBackup(): Promise<void> {
  const res = await apiFetch('/api/backup');
  if (!res.ok) throw new Error(`Backup failed (${res.status})`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `scripta-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates a lightweight, self-contained SVG thumbnail representing the page elements.
 * Capped at 180 elements so card grids stay instant.
 */
export function generatePageThumbnailSvg(elements: BoardElement[]): string {
  if (elements.length === 0) return '';
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const expand = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  const subset = elements.length > 140 ? elements.slice(-140) : elements;
  for (const el of subset) {
    if (isShapeElement(el)) {
      expand(el.x, el.y);
      expand(el.x + el.w, el.y + el.h);
    } else if (isConnectorElement(el)) {
      expand(el.start.x, el.start.y);
      expand(el.end.x, el.end.y);
    } else if (el.points.length > 0) {
      for (const p of el.points) expand(p.x, p.y);
    }
  }
  if (!Number.isFinite(minX)) return '';

  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxY - minY);
  const pad = Math.max(20, Math.max(w, h) * 0.08);
  const vx = minX - pad;
  const vy = minY - pad;
  const vw = w + pad * 2;
  const vh = h + pad * 2;
  const minStroke = Math.max(1.8, Math.max(vw, vh) * 0.0085);

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${Math.round(vx)} ${Math.round(vy)} ${Math.round(vw)} ${Math.round(vh)}" preserveAspectRatio="xMidYMid meet">`,
  ];

  for (const el of subset) {
    const color = escapeXml(el.color || '#38bdf8');
    if (isShapeElement(el)) {
      const sw = Math.max(minStroke, el.strokeWidth);
      const fill = el.fill ? escapeXml(el.fill) : 'none';
      const cx = Math.round(el.x + el.w / 2);
      const cy = Math.round(el.y + el.h / 2);
      const rot = el.rotation ? ` transform="rotate(${((el.rotation * 180) / Math.PI).toFixed(1)} ${cx} ${cy})"` : '';
      if (el.shape === 'ellipse') {
        parts.push(
          `<ellipse cx="${cx}" cy="${cy}" rx="${Math.round(Math.max(1, el.w / 2))}" ry="${Math.round(Math.max(1, el.h / 2))}" fill="${fill}" stroke="${color}" stroke-width="${sw.toFixed(1)}"${rot}/>`,
        );
      } else if (el.shape === 'diamond') {
        parts.push(
          `<polygon points="${cx},${Math.round(el.y)} ${Math.round(el.x + el.w)},${cy} ${cx},${Math.round(el.y + el.h)} ${Math.round(el.x)},${cy}" fill="${fill}" stroke="${color}" stroke-width="${sw.toFixed(1)}" stroke-linejoin="round"${rot}/>`,
        );
      } else if (el.shape === 'triangle') {
        parts.push(
          `<polygon points="${cx},${Math.round(el.y)} ${Math.round(el.x + el.w)},${Math.round(el.y + el.h)} ${Math.round(el.x)},${Math.round(el.y + el.h)}" fill="${fill}" stroke="${color}" stroke-width="${sw.toFixed(1)}" stroke-linejoin="round"${rot}/>`,
        );
      } else if (el.shape === 'parallelogram') {
        const skew = Math.round(Math.min(el.w * 0.22, el.h * 0.35));
        parts.push(
          `<polygon points="${Math.round(el.x + skew)},${Math.round(el.y)} ${Math.round(el.x + el.w)},${Math.round(el.y)} ${Math.round(el.x + el.w - skew)},${Math.round(el.y + el.h)} ${Math.round(el.x)},${Math.round(el.y + el.h)}" fill="${fill}" stroke="${color}" stroke-width="${sw.toFixed(1)}" stroke-linejoin="round"${rot}/>`,
        );
      } else if (el.shape === 'hexagon') {
        const inset = Math.round(Math.min(el.w * 0.24, el.h * 0.45));
        parts.push(
          `<polygon points="${Math.round(el.x + inset)},${Math.round(el.y)} ${Math.round(el.x + el.w - inset)},${Math.round(el.y)} ${Math.round(el.x + el.w)},${cy} ${Math.round(el.x + el.w - inset)},${Math.round(el.y + el.h)} ${Math.round(el.x + inset)},${Math.round(el.y + el.h)} ${Math.round(el.x)},${cy}" fill="${fill}" stroke="${color}" stroke-width="${sw.toFixed(1)}" stroke-linejoin="round"${rot}/>`,
        );
      } else if (el.shape === 'pill') {
        const r = Math.round(Math.min(el.w / 2, el.h / 2));
        parts.push(
          `<rect x="${Math.round(el.x)}" y="${Math.round(el.y)}" width="${Math.round(el.w)}" height="${Math.round(el.h)}" rx="${r}" fill="${fill}" stroke="${color}" stroke-width="${sw.toFixed(1)}"${rot}/>`,
        );
      } else if (el.shape === 'cylinder') {
        const ry = Math.round(Math.min(el.h * 0.16, 20, el.w * 0.25));
        const rx = Math.round(Math.max(1, el.w / 2));
        parts.push(
          `<g${rot}><rect x="${Math.round(el.x)}" y="${Math.round(el.y + ry)}" width="${Math.round(el.w)}" height="${Math.round(Math.max(1, el.h - ry * 2))}" fill="${fill}" stroke="${color}" stroke-width="${sw.toFixed(1)}"/><ellipse cx="${cx}" cy="${Math.round(el.y + ry)}" rx="${rx}" ry="${ry}" fill="${fill}" stroke="${color}" stroke-width="${sw.toFixed(1)}"/></g>`,
        );
      } else {
        const defaultR = Math.min(10, el.w * 0.2, el.h * 0.2);
        const r = Math.round(el.cornerRadius !== undefined ? el.cornerRadius : defaultR);
        parts.push(
          `<rect x="${Math.round(el.x)}" y="${Math.round(el.y)}" width="${Math.round(el.w)}" height="${Math.round(el.h)}" rx="${r}" fill="${fill}" stroke="${color}" stroke-width="${sw.toFixed(1)}"${rot}/>`,
        );
      }
    } else if (isConnectorElement(el)) {
      const sw = Math.max(minStroke, el.strokeWidth);
      parts.push(
        `<line x1="${Math.round(el.start.x)}" y1="${Math.round(el.start.y)}" x2="${Math.round(el.end.x)}" y2="${Math.round(el.end.y)}" stroke="${color}" stroke-width="${sw.toFixed(1)}" stroke-linecap="round"/>`,
      );
    } else if (el.points.length === 1) {
      const p = el.points[0];
      const r = Math.max(minStroke * 0.8, el.baseWidth * 0.6);
      parts.push(`<circle cx="${Math.round(p.x)}" cy="${Math.round(p.y)}" r="${r.toFixed(1)}" fill="${color}"/>`);
    } else if (el.points.length > 1) {
      const isHL = el.tool === 'highlighter';
      const sw = isHL ? Math.max(minStroke * 2.2, el.baseWidth * 2.5) : Math.max(minStroke, el.baseWidth);
      const step = el.points.length > 10 ? Math.max(1, Math.floor(el.points.length / 8)) : 1;
      const pts: string[] = [];
      for (let i = 0; i < el.points.length; i += step) {
        pts.push(`${Math.round(el.points[i].x)},${Math.round(el.points[i].y)}`);
      }
      const last = el.points[el.points.length - 1];
      pts.push(`${Math.round(last.x)},${Math.round(last.y)}`);
      parts.push(
        `<polyline fill="none" stroke="${color}" stroke-width="${sw.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"${isHL ? ' opacity="0.45"' : ''} points="${pts.join(' ')}"/>`,
      );
    }
  }
  parts.push('</svg>');
  return parts.join('');
}

// Per-page offline draft helpers
const DRAFT_PREFIX = 'scripta:draft:';

export interface PageDraft {
  pageId: string;
  bgType: BackgroundType;
  camera: Camera;
  elements: BoardElement[];
  savedAt: number;
}

export function savePageDraftLocal(draft: PageDraft): void {
  try {
    localStorage.setItem(`${DRAFT_PREFIX}${draft.pageId}`, JSON.stringify(draft));
  } catch {
    // Ignore quota errors
  }
}

export function loadPageDraftLocal(pageId: string): PageDraft | null {
  try {
    const raw = localStorage.getItem(`${DRAFT_PREFIX}${pageId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PageDraft;
    if (parsed && Array.isArray(parsed.elements) && typeof parsed.savedAt === 'number') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearPageDraftLocal(pageId: string): void {
  try {
    localStorage.removeItem(`${DRAFT_PREFIX}${pageId}`);
  } catch {
    // Ignore
  }
}
