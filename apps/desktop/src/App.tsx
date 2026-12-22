import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  alignWritingWindowCenter,
  appendPointToBounds,
  beautifyStrokePoints,
  buildStrokePath2D,
  computeBoardBounds,
  computeBounds,
  computeConnectorBounds,
  computeEdgeScrollVelocity,
  computeFitCamera,
  computeShapeBounds,
  computeSnapGuides,
  computeWritingWindow,
  createOneEuroState,
  elementIntersectsBounds,
  filterOneEuroPoint,
  findSnapAnchor,
  getConnectorMidpoint,
  getShapeAnchors,
  getShapeCenter,
  getShapeHandles,
  hitShapeHandle,
  hitTestElement,
  isConnectorElement,
  isShapeElement,
  isShapeKind,
  isStrokeElement,
  normDeltaToWorld,
  normalizeRect,
  renderBoardElement,
  resizeShapeByDelta,
  resolveConnectorEndpoints,
  screenToWorld,
  snapLineEnd,
  stepCursorPosition,
  syncBoundConnectors,
  translateElement,
  windowNormToWorld,
  type AlignmentGuide,
  type BackgroundType,
  type BoardElement,
  type Camera,
  type ConnectedDevice,
  type ConnectorElement,
  type ConnectorRouting,
  type ElementBinding,
  type OneEuroState,
  type Point2D,
  type ResizeHandle,
  type ScriptaWsMessage,
  type ShapeElement,
  type ShapeKind,
  type Stroke,
  type StrokePoint,
  type StrokeStyle,
  type ToolType,
} from '@scripta/shared';
import { CommandHistory, type ElementPatch, type ErasedEntry } from './history';
import {
  ArrowSvg,
  BgSvg,
  BringForwardSvg,
  ClearSvg,
  CylinderSvg,
  DiamondSvg,
  DownloadSvg,
  DuplicateSvg,
  EllipseSvg,
  EraserSvg,
  HelpSvg,
  HexagonSvg,
  HighlighterSvg,
  LineSvg,
  PaperThemeSvg,
  ParallelogramSvg,
  PenSvg,
  PillSvg,
  RectSvg,
  RedoSvg,
  SelectSvg,
  SendBackwardSvg,
  SettingsSvg,
  ShapesMoreSvg,
  StrokeStyleIcon,
  TriangleSvg,
  UndoSvg,
} from './icons';
import { TutorialModal } from './TutorialModal';
import { LandingPage } from './LandingPage';
import { NotesView } from './NotesView';
import { SettingsModal } from './SettingsModal';
import { HelpModal } from './HelpModal';
import { AuthModal } from './AuthModal';
import { CommandPalette } from './CommandPalette';
import { ToastHost, type ToastItem } from './ToastHost';
import { assetUrl } from './assets';
import {
  clearPageDraftLocal,
  downloadWorkspaceBackup,
  fetchMeApi,
  fetchNotebooks,
  fetchPageApi,
  fetchWorkspaceStats,
  generatePageThumbnailSvg,
  loadPageDraftLocal,
  logoutApi,
  patchPageMetaApi,
  savePageDraftLocal,
  savePageFullApi,
  UnauthorizedError,
  updateProfileApi,
  type AuthResponse,
  type AuthUser,
  type WorkspaceStats,
} from './api';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  type AppSettings,
} from './settings';

const COLORS = ['#f8fafc', '#38bdf8', '#34d399', '#fbbf24', '#fb7185'];
const WIDTHS = [2, 4, 7];
const SHAPE_FILLS: { label: string; value: string | undefined; swatch: string }[] = [
  { label: 'None',  value: undefined,                  swatch: 'transparent' },
  { label: 'Dark',  value: 'rgba(15, 23, 42, 0.78)',   swatch: '#0f172a' },
  { label: 'Blue',  value: 'rgba(56, 189, 248, 0.18)', swatch: '#0284c7' },
  { label: 'Green', value: 'rgba(52, 211, 153, 0.18)', swatch: '#059669' },
  { label: 'Amber', value: 'rgba(251, 191, 36, 0.18)', swatch: '#d97706' },
  { label: 'Rose',  value: 'rgba(251, 113, 133, 0.18)', swatch: '#e11d48' },
];
const LANDING_KEY = 'scripta:landing:v1';
const TUTORIAL_KEY = 'scripta:tutorial:v1';

const drawKey = (id: string) => id + '__draw';

function shouldShowLanding(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('tour') === '1') return false;
    if (params.get('welcome') === '1') return true;
    return window.localStorage.getItem(LANDING_KEY) !== 'seen';
  } catch {
    return true;
  }
}

function hasSeenTutorial(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(TUTORIAL_KEY) === 'seen';
  } catch {
    return false;
  }
}

function shouldShowTutorialFromUrl(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('tour') === '1';
  } catch {
    return false;
  }
}

interface PairingState {
  sessionId: string;
  pairCode: string;
  hostToken: string;
  qrDataUrl: string;
  mobileUrl: string;
}

type SelectDragState =
  | {
      mode: 'move';
      elementId: string;
      startWorld: Point2D;
      snapshots: Map<string, BoardElement>;
    }
  | {
      mode: 'resize';
      elementId: string;
      handle: ResizeHandle;
      origShape: ShapeElement;
      startWorld: Point2D;
      snapshots: Map<string, BoardElement>;
    }
  | {
      mode: 'rotate';
      elementId: string;
      origShape: ShapeElement;
      startAngle: number;
      origRotation: number;
      snapshots: Map<string, BoardElement>;
    }
  | {
      mode: 'endpoint';
      elementId: string;
      which: 'start' | 'end';
      origConn: ConnectorElement;
    };

type RemoteDragState =
  | {
      kind: 'move';
      strokeId: string;
      elementId: string;
      orig: BoardElement;
      snapshots: Map<string, BoardElement>;
      dx: number;
      dy: number;
    }
  | {
      kind: 'resize';
      strokeId: string;
      elementId: string;
      handle: ResizeHandle;
      origShape: ShapeElement;
      snapshots: Map<string, BoardElement>;
      dx: number;
      dy: number;
    }
  | {
      kind: 'rotate';
      strokeId: string;
      elementId: string;
      origShape: ShapeElement;
      snapshots: Map<string, BoardElement>;
      origRotation: number;
      startAngle: number;
    }
  | {
      kind: 'endpoint';
      strokeId: string;
      elementId: string;
      which: 'start' | 'end';
      origConn: ConnectorElement;
      curPt: Point2D;
    };

interface PreviewShapeDraft {
  kind: 'shape';
  shape: ShapeKind;
  start: Point2D;
  current: Point2D;
  color: string;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
  cornerRadius?: number;
  fill?: string;
}

interface PreviewConnectorDraft {
  kind: 'connector';
  variant: 'line' | 'arrow';
  routing: ConnectorRouting;
  start: Point2D;
  end: Point2D;
  startBinding: ElementBinding | null;
  endBinding: ElementBinding | null;
  color: string;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
}

type ActiveDraft = PreviewShapeDraft | PreviewConnectorDraft;

function isShapeTool(t: ToolType): t is ShapeKind {
  return isShapeKind(t);
}

function isConnectorTool(t: ToolType): t is 'line' | 'arrow' {
  return t === 'line' || t === 'arrow';
}

function cursorForHandle(handle: ResizeHandle | 'rotate', rotation = 0): string {
  if (handle === 'rotate') return 'grab';
  const baseAngles: Record<ResizeHandle, number> = {
    e: 0, se: 45, s: 90, sw: 135, w: 180, nw: 225, n: 270, ne: 315,
  };
  const deg = ((baseAngles[handle] + (rotation * 180) / Math.PI) % 180 + 180) % 180;
  if (deg < 22.5 || deg >= 157.5) return 'ew-resize';
  if (deg < 67.5) return 'nwse-resize';
  if (deg < 112.5) return 'ns-resize';
  return 'nesw-resize';
}

function collectElementSnapshots(elements: BoardElement[], target: BoardElement): Map<string, BoardElement> {
  const snaps = new Map<string, BoardElement>([[target.id, target]]);
  if (isShapeElement(target)) {
    for (const el of elements) {
      if (isConnectorElement(el) && (el.startBinding?.elementId === target.id || el.endBinding?.elementId === target.id)) {
        snaps.set(el.id, el);
      }
    }
  }
  return snaps;
}

const SHAPE_LABELS: Record<ShapeKind, string> = {
  rect: 'Rect',
  ellipse: 'Ellipse',
  diamond: 'Diamond',
  triangle: 'Triangle',
  parallelogram: 'I/O',
  pill: 'Pill',
  hexagon: 'Hexagon',
  cylinder: 'DB',
};

const LIGHT_SHAPE_FILLS: { label: string; value: string | undefined; swatch: string }[] = [
  { label: 'None',  value: undefined,                  swatch: 'transparent' },
  { label: 'Paper', value: 'rgba(255, 255, 255, 0.9)', swatch: '#ffffff' },
  { label: 'Blue',  value: 'rgba(2, 132, 199, 0.14)',  swatch: '#0284c7' },
  { label: 'Green', value: 'rgba(5, 150, 105, 0.14)',  swatch: '#059669' },
  { label: 'Amber', value: 'rgba(217, 119, 6, 0.14)',  swatch: '#d97706' },
  { label: 'Rose',  value: 'rgba(225, 29, 72, 0.14)',  swatch: '#e11d48' },
];

const VALID_BG_TYPES: readonly BackgroundType[] = ['dots', 'grid', 'lined', 'plain'];

function mergeServerSettings(raw: Record<string, unknown> | undefined | null, base: AppSettings): AppSettings {
  if (!raw || typeof raw !== 'object') return base;
  const clampNum = (val: unknown, fallback: number, min: number, max: number): number => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(Math.max(n, min), max);
  };
  return {
    phoneSmoothness: raw.phoneSmoothness !== undefined
      ? clampNum(raw.phoneSmoothness, base.phoneSmoothness, 0, 100)
      : base.phoneSmoothness,
    cursorGlideMs: raw.cursorGlideMs !== undefined
      ? clampNum(raw.cursorGlideMs, base.cursorGlideMs, 0, 120)
      : base.cursorGlideMs,
    writingWindowRatio: raw.writingWindowRatio !== undefined
      ? clampNum(raw.writingWindowRatio, base.writingWindowRatio, 0.2, 0.9)
      : base.writingWindowRatio,
    paperTheme: raw.paperTheme === 'light' ? 'light' : raw.paperTheme === 'dark' ? 'dark' : base.paperTheme,
    defaultBgType:
      typeof raw.defaultBgType === 'string' && (VALID_BG_TYPES as readonly string[]).includes(raw.defaultBgType)
        ? (raw.defaultBgType as BackgroundType)
        : base.defaultBgType,
    snapToGuides: typeof raw.snapToGuides === 'boolean' ? raw.snapToGuides : base.snapToGuides,
    showTutorialOnStart:
      typeof raw.showTutorialOnStart === 'boolean' ? raw.showTutorialOnStart : base.showTutorialOnStart,
  };
}

export default function App() {
  // ── Canvas refs ──────────────────────────────────────────────────────────
  const staticCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cursorCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // ── Board state refs ─────────────────────────────────────────────────────
  const elementsRef        = useRef<BoardElement[]>([]);
  const historyRef         = useRef<CommandHistory>(new CommandHistory());
  const activeLocalRef     = useRef<Stroke | null>(null);
  const activeLocalDraftRef = useRef<ActiveDraft | null>(null);
  const activeRemoteRef    = useRef<Map<string, Stroke>>(new Map());
  const activeRemoteDraftRef = useRef<Map<string, ActiveDraft>>(new Map());
  const erasingLocalRef    = useRef<ErasedEntry[] | null>(null);
  const erasingRemoteRef   = useRef<Map<string, ErasedEntry[]>>(new Map());
  const remotePrevNormRef  = useRef<Map<string, Point2D>>(new Map());
  const remoteMoveMetaRef  = useRef<Map<string, { startNorm: Point2D; maxDistSq: number; startedAt: number }>>(new Map());

  // Selection / editing refs
  const selectedIdRef      = useRef<string | null>(null);
  const selectDragRef      = useRef<SelectDragState | null>(null);
  const hoveredHandleRef   = useRef<ResizeHandle | 'rotate' | 'start' | 'end' | null>(null);
  const hoveredElIdRef     = useRef<string | null>(null);
  const alignmentGuidesRef = useRef<AlignmentGuide[]>([]);
  const sizeBadgeRef       = useRef<{ x: number; y: number; text: string } | null>(null);
  const snapPreviewRef     = useRef<{
    shape: ShapeElement;
    activeAnchor?: ElementBinding;
  } | null>(null);

  const localPointerIdRef = useRef<number | null>(null);
  const cameraRef         = useRef<Camera>({ x: 0, y: 0, zoom: 1 });
  const phoneAspectRef    = useRef<number>(9 / 16);
  const vpWidthRef        = useRef<number>(typeof window !== 'undefined' ? window.innerWidth : 1280);
  const vpHeightRef       = useRef<number>(typeof window !== 'undefined' ? window.innerHeight : 720);
  const dprRef            = useRef<number>(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);

  /** True target cursor, smoothly rendered display cursor, and invisible writing-window centre. */
  const cursorTargetWorldRef  = useRef<Point2D>({ x: 0, y: 0 });
  const cursorDisplayWorldRef = useRef<Point2D>({ x: 0, y: 0 });
  const windowCenterRef       = useRef<Point2D>({ x: 0, y: 0 });
  const needsWindowAlignRef   = useRef<boolean>(false);

  // Rendering caches & rAF coalescing scheduler
  const strokePathCacheRef = useRef<WeakMap<Stroke, Path2D>>(new WeakMap());
  const dotPatternCacheRef = useRef<{
    stepKey: number;
    dpr: number;
    theme: 'dark' | 'light';
    pattern: CanvasPattern;
    tileSize: number;
  } | null>(null);
  const gridPatternCacheRef = useRef<{
    stepKey: number;
    dpr: number;
    theme: 'dark' | 'light';
    pattern: CanvasPattern;
    tileSize: number;
  } | null>(null);
  const linedPatternCacheRef = useRef<{
    stepKey: number;
    dpr: number;
    theme: 'dark' | 'light';
    pattern: CanvasPattern;
    tileSize: number;
  } | null>(null);
  const paperGrainPatternRef = useRef<CanvasPattern | null>(null);
  const saveTimerRef            = useRef<number | null>(null);
  const saveRetryTimerRef       = useRef<number | null>(null);
  const saveRetryCountRef       = useRef<number>(0);
  const loadedPageIdRef         = useRef<string | null>(null);
  const elementsDirtyRef        = useRef<boolean>(false);
  const metaDirtyRef            = useRef<boolean>(false);
  const dirtyStaticRef          = useRef<boolean>(false);
  const dirtyActiveRef          = useRef<boolean>(false);
  const pendingAppendElsRef     = useRef<BoardElement[]>([]);
  const rafIdRef                = useRef<number | null>(null);
  const lastFrameTsRef          = useRef<number | null>(null);
  const lastZoomPctRef          = useRef<number>(100);

  // Modifier / panning
  const modHeldRef         = useRef(false);
  const altHeldRef         = useRef(false);
  const shiftHeldRef       = useRef(false);
  const spaceHeldRef       = useRef(false);
  const panningRef         = useRef<{ startX: number; startY: number; camX: number; camY: number } | null>(null);
  const lastMouseClientRef = useRef<Point2D | null>(null);
  const remoteDragRef      = useRef<RemoteDragState | null>(null);

  // WebSocket
  const wsRef = useRef<WebSocket | null>(null);

  // ── React state (UI only) ────────────────────────────────────────────────
  const [tool,           setTool]           = useState<ToolType>('pen');
  const [color,          setColor]          = useState<string>(COLORS[1]);
  const [width,          setWidth]          = useState<number>(WIDTHS[1]);
  const [strokeStyle,    setStrokeStyle]    = useState<StrokeStyle>('solid');
  const [shapeFill,      setShapeFill]      = useState<string | undefined>(SHAPE_FILLS[1].value);
  const [cornerRadius,   setCornerRadius]   = useState<number>(10);
  const [connRouting,    setConnRouting]    = useState<ConnectorRouting>('straight');
  const [settings,       setSettings]       = useState<AppSettings>(() => loadSettings());
  const [bgType,         setBgType]         = useState<BackgroundType>(() => loadSettings().defaultBgType);
  const [selectedId,     setSelectedId]     = useState<string | null>(null);
  const [uiTick,         setUiTick]         = useState<number>(0);
  const [editingElId,    setEditingElId]    = useState<string | null>(null);
  const [labelInput,     setLabelInput]     = useState<string>('');
  const [canUndo,        setCanUndo]        = useState(false);
  const [canRedo,        setCanRedo]        = useState(false);
  const [zoomPct,        setZoomPct]        = useState(100);
  const [modHeld,        setModHeld]        = useState(false);
  const [altHeld,        setAltHeld]        = useState(false);
  const [spaceHeld,      setSpaceHeld]      = useState(false);
  const [hoverCursor,    setHoverCursor]    = useState<string | null>(null);
  const [showShapesMenu, setShowShapesMenu] = useState(false);
  const [phoneConnected, setPhoneConnected] = useState(false);
  const [connectedDevices, setConnectedDevices] = useState<ConnectedDevice[]>([]);
  const [pendingDevice, setPendingDevice] = useState<{ deviceId: string; deviceName: string } | null>(null);
  const [showDevicesMenu,  setShowDevicesMenu]  = useState(false);
  const [route, setRoute] = useState<'/' | '/notes' | '/draw'>(() => {
    if (typeof window === 'undefined') return '/draw';
    const p = window.location.pathname;
    const params = new URLSearchParams(window.location.search);
    if (params.get('tour') === '1' || params.get('welcome') === '1') return '/';
    if (p.startsWith('/draw')) return '/draw';
    if (p.startsWith('/notes')) return '/notes';
    try {
      if (window.localStorage.getItem(LANDING_KEY) === 'seen') return '/notes';
    } catch { /* ignore */ }
    return '/';
  });
  const [activePageId, setActivePageId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('page');
  });
  const activePageIdRef = useRef<string | null>(activePageId);
  activePageIdRef.current = activePageId;
  const [showQrModal,    setShowQrModal]    = useState(false);
  const [pairing,        setPairing]        = useState<PairingState | null>(null);
  const [pairError,      setPairError]      = useState<string | null>(null);
  const [authUser,       setAuthUser]       = useState<AuthUser | null>(null);
  const [authChecking,   setAuthChecking]   = useState<boolean>(true);
  const [authModalMode,  setAuthModalMode]  = useState<'login' | 'register' | null>(null);
  const [settingsTab,    setSettingsTab]    = useState<'appearance' | 'input' | 'account' | 'data'>('appearance');
  const [workspaceStats, setWorkspaceStats] = useState<WorkspaceStats | null>(null);
  const settingsSyncTimerRef = useRef<number | null>(null);
  const authUserRef      = useRef<AuthUser | null>(null);
  authUserRef.current    = authUser;
  const [showLanding,    setShowLanding]    = useState<boolean>(() => shouldShowLanding());
  const [showTutorial,   setShowTutorial]   = useState<boolean>(() => shouldShowTutorialFromUrl());
  const [showSettings,   setShowSettings]   = useState(false);
  const [showHelp,       setShowHelp]       = useState(false);
  const [showMoreMenu,   setShowMoreMenu]   = useState(false);
  const [showPalette,    setShowPalette]    = useState(false);
  const [saveStatus,     setSaveStatus]     = useState<'saved' | 'saving' | 'dirty' | 'error'>('saved');
  const [activePageTitle, setActivePageTitle] = useState<string>('Untitled');
  const [pageTitleDraft, setPageTitleDraft] = useState<string>('Untitled');
  const [contentOffscreen, setContentOffscreen] = useState<boolean>(false);
  const [toasts,         setToasts]         = useState<ToastItem[]>([]);
  const offscreenRef = useRef<boolean>(false);
  const toastTimerMapRef = useRef<Map<string, number>>(new Map());

  // Ref mirrors for event handlers
  const toolRef            = useRef(tool);
  const colorRef           = useRef(color);
  const widthRef           = useRef(width);
  const strokeStyleRef     = useRef<StrokeStyle>(strokeStyle);
  const shapeFillRef       = useRef<string | undefined>(shapeFill);
  const cornerRadiusRef    = useRef<number>(cornerRadius);
  const connRoutingRef     = useRef(connRouting);
  const bgTypeRef          = useRef<BackgroundType>(bgType);
  const editingElIdRef     = useRef(editingElId);
  const phoneConnectedRef  = useRef(false);
  const settingsRef            = useRef<AppSettings>(settings);
  const remoteSmoothNormRef    = useRef<Map<string, OneEuroState>>(new Map());
  const remoteLastRawPointRef  = useRef<Map<string, StrokePoint>>(new Map());
  const remoteStartRawPointRef = useRef<Map<string, Point2D>>(new Map());
  const suppressTutorialRef    = useRef(false);
  const modalOpenRef           = useRef(false);
  toolRef.current           = tool;
  colorRef.current          = color;
  widthRef.current          = width;
  strokeStyleRef.current    = strokeStyle;
  shapeFillRef.current      = shapeFill;
  cornerRadiusRef.current   = cornerRadius;
  connRoutingRef.current    = connRouting;
  bgTypeRef.current         = bgType;
  editingElIdRef.current    = editingElId;
  settingsRef.current       = settings;
  const authRequiredOnRoute = !authChecking && !authUser && (route === '/notes' || route === '/draw');
  modalOpenRef.current      = showLanding || showTutorial || showSettings || showHelp || showQrModal || showPalette || Boolean(authModalMode) || authRequiredOnRoute;

  // ── Helpers ──────────────────────────────────────────────────────────────

  const sendToMobile = useCallback((type: string, payload: unknown) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ v: 1, type, seq: 0, ts: Date.now(), payload }));
  }, []);

  const syncHistoryFlags = useCallback(() => {
    setCanUndo(historyRef.current.canUndo);
    setCanRedo(historyRef.current.canRedo);
    setUiTick((t) => t + 1);
  }, []);

  const syncSettingsToServer = useCallback((next: AppSettings) => {
    if (!authUserRef.current) return;
    if (settingsSyncTimerRef.current !== null) {
      window.clearTimeout(settingsSyncTimerRef.current);
    }
    settingsSyncTimerRef.current = window.setTimeout(() => {
      settingsSyncTimerRef.current = null;
      if (!authUserRef.current) return;
      void updateProfileApi({ settings: next }).catch((err) => {
        if (err instanceof UnauthorizedError) {
          setAuthUser(null);
        }
      });
    }, 500);
  }, []);

  const updateSettings = useCallback((next: AppSettings) => {
    setSettings(next);
    saveSettings(next);
    syncSettingsToServer(next);
  }, [syncSettingsToServer]);

  const resetSettings = useCallback(() => {
    const next = { ...DEFAULT_SETTINGS };
    setSettings(next);
    saveSettings(next);
    syncSettingsToServer(next);
  }, [syncSettingsToServer]);

  // Restore authenticated session on mount
  useEffect(() => {
    let cancelled = false;
    void fetchMeApi()
      .then((res: AuthResponse) => {
        if (cancelled) return;
        setAuthUser(res.user);
        setSettings((prev) => {
          const merged = mergeServerSettings(res.settings, prev);
          saveSettings(merged);
          return merged;
        });
      })
      .catch(() => {
        if (cancelled) return;
        setAuthUser(null);
      })
      .finally(() => {
        if (!cancelled) setAuthChecking(false);
      });
    return () => {
      cancelled = true;
      if (settingsSyncTimerRef.current !== null) {
        window.clearTimeout(settingsSyncTimerRef.current);
      }
    };
  }, []);

  // Fetch workspace stats when Settings opens so Data tab stays current
  useEffect(() => {
    if (!showSettings || !authUser) return;
    let cancelled = false;
    void fetchWorkspaceStats()
      .then((st) => {
        if (!cancelled) setWorkspaceStats(st);
      })
      .catch(() => { /* ignore */ });
    return () => { cancelled = true; };
  }, [showSettings, authUser]);

  const dismissToast = useCallback((id: string) => {
    const t = toastTimerMapRef.current.get(id);
    if (t !== undefined) {
      window.clearTimeout(t);
      toastTimerMapRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback((toast: Omit<ToastItem, 'id'>, durationMs = 4200) => {
    const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { ...toast, id }]);
    if (durationMs > 0) {
      const timer = window.setTimeout(() => {
        toastTimerMapRef.current.delete(id);
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, durationMs);
      toastTimerMapRef.current.set(id, timer);
    }
    return id;
  }, []);

  const updateOffscreenFlag = useCallback(() => {
    const els = elementsRef.current;
    if (els.length === 0) {
      if (offscreenRef.current) {
        offscreenRef.current = false;
        setContentOffscreen(false);
      }
      return;
    }
    const b = computeBoardBounds(els);
    if (!b) return;
    const cam = cameraRef.current;
    const vx1 = cam.x;
    const vy1 = cam.y;
    const vx2 = cam.x + vpWidthRef.current / Math.max(0.05, cam.zoom);
    const vy2 = cam.y + vpHeightRef.current / Math.max(0.05, cam.zoom);
    const intersects = !(b.maxX < vx1 || b.minX > vx2 || b.maxY < vy1 || b.minY > vy2);
    const nextOff = !intersects;
    if (nextOff !== offscreenRef.current) {
      offscreenRef.current = nextOff;
      setContentOffscreen(nextOff);
    }
  }, []);

  const flushSave = useCallback((keepalive = false) => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (saveRetryTimerRef.current !== null) {
      window.clearTimeout(saveRetryTimerRef.current);
      saveRetryTimerRef.current = null;
    }
    const pageId = activePageIdRef.current;
    const needElements = elementsDirtyRef.current;
    const needMeta = metaDirtyRef.current;
    if (!needElements && !needMeta) return;

    // Never overwrite a different or unloaded SQLite page!
    if (!pageId || loadedPageIdRef.current !== pageId) {
      if (pageId) {
        savePageDraftLocal({
          pageId,
          bgType: bgTypeRef.current,
          camera: { ...cameraRef.current },
          elements: elementsRef.current,
          savedAt: Date.now(),
        });
      }
      return;
    }

    const bgSnap = bgTypeRef.current;
    const camSnap = { ...cameraRef.current };
    const elsSnap = elementsRef.current;

    if (needElements) {
      savePageDraftLocal({
        pageId,
        bgType: bgSnap,
        camera: camSnap,
        elements: elsSnap,
        savedAt: Date.now(),
      });
    }

    setSaveStatus('saving');
    const thumbSvg = needElements ? generatePageThumbnailSvg(elsSnap) : undefined;
    const promise = needElements
      ? savePageFullApi(pageId, { bgType: bgSnap, camera: camSnap, elements: elsSnap, thumbnailSvg: thumbSvg }, keepalive)
      : patchPageMetaApi(pageId, { bgType: bgSnap, camera: camSnap }, keepalive);

    void promise
      .then(() => {
        if (activePageIdRef.current === pageId) {
          elementsDirtyRef.current = false;
          metaDirtyRef.current = false;
          saveRetryCountRef.current = 0;
          setSaveStatus('saved');
        }
        clearPageDraftLocal(pageId);
      })
      .catch(() => {
        if (activePageIdRef.current === pageId) {
          setSaveStatus('error');
          const retryDelay = Math.min(15_000, 1500 * 2 ** saveRetryCountRef.current);
          saveRetryCountRef.current = Math.min(4, saveRetryCountRef.current + 1);
          if (!keepalive) {
            saveRetryTimerRef.current = window.setTimeout(() => {
              saveRetryTimerRef.current = null;
              flushSave(false);
            }, retryDelay);
          }
        }
      });
  }, []);

  const scheduleSave = useCallback((kind: 'elements' | 'meta' = 'elements') => {
    if (kind === 'elements') elementsDirtyRef.current = true;
    else metaDirtyRef.current = true;
    updateOffscreenFlag();

    const pageId = activePageIdRef.current;
    if (kind === 'elements' && pageId && loadedPageIdRef.current === pageId) {
      savePageDraftLocal({
        pageId,
        bgType: bgTypeRef.current,
        camera: { ...cameraRef.current },
        elements: elementsRef.current,
        savedAt: Date.now(),
      });
    }
    setSaveStatus('dirty');

    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    const delay = kind === 'meta' ? 600 : 800;
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      flushSave(false);
    }, delay);
  }, [flushSave, updateOffscreenFlag]);

  const navigateTo = useCallback((nextRoute: '/' | '/notes' | '/draw', pageId?: string | null) => {
    // Always flush any unsaved changes BEFORE switching activePageId or route!
    flushSave(false);
    setShowMoreMenu(false);
    setShowDevicesMenu(false);

    const url = nextRoute === '/draw' && pageId
      ? `/draw?page=${encodeURIComponent(pageId)}`
      : nextRoute;
    try {
      window.history.pushState({}, '', url);
    } catch { /* ignore */ }
    setRoute(nextRoute);
    if (nextRoute === '/draw' && pageId !== undefined) {
      setActivePageId(pageId);
      activePageIdRef.current = pageId;
    }
    setShowLanding(nextRoute === '/');
  }, [flushSave]);

  const commitPageTitle = useCallback(() => {
    const pageId = activePageIdRef.current;
    const trimmed = pageTitleDraft.trim();
    if (!trimmed || trimmed === activePageTitle) {
      setPageTitleDraft(activePageTitle);
      return;
    }
    setActivePageTitle(trimmed);
    setPageTitleDraft(trimmed);
    if (!pageId) return;
    void patchPageMetaApi(pageId, { title: trimmed })
      .then(() => setSaveStatus('saved'))
      .catch(() => pushToast({ message: 'Could not rename page', tone: 'danger' }));
  }, [pageTitleDraft, activePageTitle, pushToast]);

  useEffect(() => {
    const onPop = () => {
      const p = window.location.pathname;
      const pg = new URLSearchParams(window.location.search).get('page');
      if (p.startsWith('/draw')) {
        setRoute('/draw');
        setActivePageId(pg);
        setShowLanding(false);
      } else if (p.startsWith('/notes')) {
        setRoute('/notes');
        setShowLanding(false);
      } else {
        setRoute('/');
        setShowLanding(true);
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const getWritingWindow = useCallback(
    () =>
      computeWritingWindow(
        windowCenterRef.current,
        phoneAspectRef.current,
        cameraRef.current,
        vpWidthRef.current,
        vpHeightRef.current,
        settingsRef.current.writingWindowRatio,
      ),
    [],
  );

  const getCachedStrokePath = useCallback((stroke: Stroke): Path2D | null => {
    if (stroke.points.length < 2) return null;
    let cached = strokePathCacheRef.current.get(stroke);
    if (!cached) {
      const built = buildStrokePath2D(stroke.points);
      if (built) {
        strokePathCacheRef.current.set(stroke, built);
        cached = built;
      }
    }
    return cached ?? null;
  }, []);

  const buildElementMap = useCallback(() => {
    const map = new Map<string, BoardElement>();
    for (const el of elementsRef.current) map.set(el.id, el);
    return map;
  }, []);

  const buildDraftConnector = useCallback(
    (d: PreviewConnectorDraft): ConnectorElement => {
      const stub: ConnectorElement = {
        id: '__draft__',
        kind: 'connector',
        variant: d.variant,
        routing: d.routing,
        start: d.start,
        end: d.end,
        startBinding: d.startBinding,
        endBinding: d.endBinding,
        color: d.color,
        strokeWidth: d.strokeWidth,
        strokeStyle: d.strokeStyle,
        bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
        createdAt: 0,
      };
      const byId = buildElementMap();
      const { start, end } = resolveConnectorEndpoints(stub, byId);
      return {
        ...stub,
        start,
        end,
        bounds: computeConnectorBounds(stub, start, end),
      };
    },
    [buildElementMap],
  );

  // ── Render layers ────────────────────────────────────────────────────────

  const renderStaticLayer = useCallback(() => {
    const canvas = staticCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = dprRef.current;
    const w   = vpWidthRef.current;
    const h   = vpHeightRef.current;
    const theme = settingsRef.current.paperTheme;
    const isLight = theme === 'light';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (isLight) {
      ctx.fillStyle = '#f7f4eb';
      ctx.fillRect(0, 0, w, h);
      if (!paperGrainPatternRef.current) {
        const gCanvas = document.createElement('canvas');
        gCanvas.width = 96;
        gCanvas.height = 96;
        const gCtx = gCanvas.getContext('2d');
        if (gCtx) {
          for (let i = 0; i < 220; i++) {
            const gx = (i * 37) % 96;
            const gy = (i * 61) % 96;
            gCtx.fillStyle = i % 2 === 0 ? 'rgba(120, 96, 64, 0.035)' : 'rgba(255, 255, 255, 0.06)';
            gCtx.fillRect(gx, gy, 1.5, 1.5);
          }
          paperGrainPatternRef.current = ctx.createPattern(gCanvas, 'repeat');
        }
      }
      if (paperGrainPatternRef.current) {
        ctx.fillStyle = paperGrainPatternRef.current;
        ctx.fillRect(0, 0, w, h);
      }
    }

    const cam  = cameraRef.current;
    const step = 32 * cam.zoom;
    const bg   = bgTypeRef.current;
    if (bg !== 'plain' && step >= 10) {
      const offX = ((-cam.x * cam.zoom) % step + step) % step;
      const offY = ((-cam.y * cam.zoom) % step + step) % step;
      const stepKey = Math.round(step * 100);

      if (bg === 'dots') {
        let cached = dotPatternCacheRef.current;
        if (!cached || cached.stepKey !== stepKey || cached.dpr !== dpr || cached.theme !== theme) {
          const tileSize = 64;
          const tileCanvas = document.createElement('canvas');
          tileCanvas.width = tileSize;
          tileCanvas.height = tileSize;
          const tCtx = tileCanvas.getContext('2d');
          if (tCtx) {
            tCtx.fillStyle = isLight ? 'rgba(100, 116, 139, 0.4)' : '#1e293b';
            const dotSize = (1.5 * tileSize) / step;
            tCtx.fillRect(0, 0, dotSize, dotSize);
            const pattern = ctx.createPattern(tileCanvas, 'repeat');
            if (pattern && typeof pattern.setTransform === 'function') {
              cached = { stepKey, dpr, theme, pattern, tileSize };
              dotPatternCacheRef.current = cached;
            }
          }
        }
        if (cached && typeof cached.pattern.setTransform === 'function') {
          const scale = step / cached.tileSize;
          cached.pattern.setTransform({ a: scale, b: 0, c: 0, d: scale, e: offX, f: offY });
          ctx.fillStyle = cached.pattern;
          ctx.fillRect(0, 0, w, h);
        }
      } else if (bg === 'grid') {
        let cached = gridPatternCacheRef.current;
        if (!cached || cached.stepKey !== stepKey || cached.dpr !== dpr || cached.theme !== theme) {
          const tileSize = 64;
          const tileCanvas = document.createElement('canvas');
          tileCanvas.width = tileSize;
          tileCanvas.height = tileSize;
          const tCtx = tileCanvas.getContext('2d');
          if (tCtx) {
            tCtx.fillStyle = isLight ? 'rgba(148, 163, 184, 0.34)' : 'rgba(30, 41, 59, 0.75)';
            const lineW = Math.max(0.75, tileSize / step);
            tCtx.fillRect(0, 0, tileSize, lineW);
            tCtx.fillRect(0, 0, lineW, tileSize);
            const pattern = ctx.createPattern(tileCanvas, 'repeat');
            if (pattern && typeof pattern.setTransform === 'function') {
              cached = { stepKey, dpr, theme, pattern, tileSize };
              gridPatternCacheRef.current = cached;
            }
          }
        }
        if (cached && typeof cached.pattern.setTransform === 'function') {
          const scale = step / cached.tileSize;
          cached.pattern.setTransform({ a: scale, b: 0, c: 0, d: scale, e: offX, f: offY });
          ctx.fillStyle = cached.pattern;
          ctx.fillRect(0, 0, w, h);
        }
      } else if (bg === 'lined') {
        let cached = linedPatternCacheRef.current;
        if (!cached || cached.stepKey !== stepKey || cached.dpr !== dpr || cached.theme !== theme) {
          const tileSize = 64;
          const tileCanvas = document.createElement('canvas');
          tileCanvas.width = tileSize;
          tileCanvas.height = tileSize;
          const tCtx = tileCanvas.getContext('2d');
          if (tCtx) {
            tCtx.fillStyle = isLight ? 'rgba(59, 130, 246, 0.22)' : 'rgba(56, 189, 248, 0.14)';
            const lineW = Math.max(0.75, tileSize / step);
            tCtx.fillRect(0, 0, tileSize, lineW);
            const pattern = ctx.createPattern(tileCanvas, 'repeat');
            if (pattern && typeof pattern.setTransform === 'function') {
              cached = { stepKey, dpr, theme, pattern, tileSize };
              linedPatternCacheRef.current = cached;
            }
          }
        }
        if (cached && typeof cached.pattern.setTransform === 'function') {
          const scale = step / cached.tileSize;
          cached.pattern.setTransform({ a: scale, b: 0, c: 0, d: scale, e: offX, f: offY });
          ctx.fillStyle = cached.pattern;
          ctx.fillRect(0, 0, w, h);
        }
      }
    }

    const viewBounds = {
      minX: cam.x - 50,
      minY: cam.y - 50,
      maxX: cam.x + w / cam.zoom + 50,
      maxY: cam.y + h / cam.zoom + 50,
    };

    const byId = buildElementMap();
    ctx.save();
    ctx.translate(-cam.x * cam.zoom, -cam.y * cam.zoom);
    ctx.scale(cam.zoom, cam.zoom);
    for (const el of elementsRef.current) {
      if (elementIntersectsBounds(el, viewBounds)) {
        renderBoardElement(ctx, el, byId, strokePathCacheRef.current, theme);
      }
    }
    ctx.restore();
  }, [buildElementMap]);

  const appendElementToStaticLayer = useCallback((el: BoardElement) => {
    const canvas = staticCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = dprRef.current;
    const cam = cameraRef.current;
    const byId = buildElementMap();
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.translate(-cam.x * cam.zoom, -cam.y * cam.zoom);
    ctx.scale(cam.zoom, cam.zoom);
    renderBoardElement(ctx, el, byId, strokePathCacheRef.current, settingsRef.current.paperTheme);
    ctx.restore();
  }, [buildElementMap]);

  const renderDraft = useCallback(
    (ctx: CanvasRenderingContext2D, draft: ActiveDraft, byId: Map<string, BoardElement>) => {
      const theme = settingsRef.current.paperTheme;
      if (draft.kind === 'shape') {
        const r = normalizeRect(draft.start, draft.current, shiftHeldRef.current);
        const shapeEl: ShapeElement = {
          id: '__draft__',
          kind: 'shape',
          shape: draft.shape,
          x: r.x,
          y: r.y,
          w: r.w,
          h: r.h,
          color: draft.color,
          strokeWidth: draft.strokeWidth,
          strokeStyle: draft.strokeStyle,
          cornerRadius: draft.cornerRadius,
          fill: draft.fill,
          bounds: computeShapeBounds(r),
          createdAt: 0,
        };
        renderBoardElement(ctx, shapeEl, byId, undefined, theme);
        return;
      }
      const conn = buildDraftConnector(draft);
      renderBoardElement(ctx, conn, byId, undefined, theme);
    },
    [buildDraftConnector],
  );

  const renderActiveLayer = useCallback(() => {
    const canvas = activeCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = dprRef.current;
    const w   = vpWidthRef.current;
    const h   = vpHeightRef.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const cam  = cameraRef.current;
    const byId = buildElementMap();
    ctx.save();
    ctx.translate(-cam.x * cam.zoom, -cam.y * cam.zoom);
    ctx.scale(cam.zoom, cam.zoom);

    // Active strokes & shape/connector drafts
    if (activeLocalRef.current) renderBoardElement(ctx, activeLocalRef.current, byId);
    if (activeLocalDraftRef.current) renderDraft(ctx, activeLocalDraftRef.current, byId);
    for (const s of activeRemoteRef.current.values()) renderBoardElement(ctx, s, byId);
    for (const d of activeRemoteDraftRef.current.values()) renderDraft(ctx, d, byId);

    // ── Smart alignment guides (moving/resizing shapes) ───────────────────
    const guides = alignmentGuidesRef.current;
    if (guides.length > 0) {
      ctx.save();
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 1.25 / cam.zoom;
      ctx.setLineDash([4 / cam.zoom, 4 / cam.zoom]);
      for (const g of guides) {
        ctx.beginPath();
        if (g.axis === 'x') {
          ctx.moveTo(g.pos, g.from);
          ctx.lineTo(g.pos, g.to);
        } else {
          ctx.moveTo(g.from, g.pos);
          ctx.lineTo(g.to, g.pos);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    }

    // ── Magnetic anchor port preview (when drawing/rebinding connectors) ──
    const snapPreview = snapPreviewRef.current;
    if (snapPreview) {
      const anchors = getShapeAnchors(snapPreview.shape);
      const portR = 4.5 / cam.zoom;
      ctx.save();
      for (const a of anchors) {
        const isHot = snapPreview.activeAnchor?.anchor === a.side;
        ctx.beginPath();
        ctx.arc(a.pt.x, a.pt.y, isHot ? portR * 1.45 : portR, 0, Math.PI * 2);
        ctx.fillStyle = isHot ? '#38bdf8' : 'rgba(56, 189, 248, 0.35)';
        ctx.fill();
        ctx.strokeStyle = isHot ? '#f8fafc' : '#38bdf8';
        ctx.lineWidth = 1.5 / cam.zoom;
        ctx.stroke();
      }
      ctx.restore();
    }

    // ── Hover outline on unselected element in Select mode ────────────────
    const hoverId = hoveredElIdRef.current;
    const selId = selectedIdRef.current;
    if (hoverId && hoverId !== selId && toolRef.current === 'select' && !selectDragRef.current) {
      const hovered = byId.get(hoverId);
      if (hovered) {
        ctx.save();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
        ctx.lineWidth = 1.25 / cam.zoom;
        if (isShapeElement(hovered) && hovered.rotation) {
          const c = getShapeCenter(hovered);
          ctx.translate(c.x, c.y);
          ctx.rotate(hovered.rotation);
          ctx.translate(-c.x, -c.y);
          const pad = 4 / cam.zoom;
          ctx.strokeRect(hovered.x - pad, hovered.y - pad, hovered.w + pad * 2, hovered.h + pad * 2);
        } else {
          const b = hovered.bounds;
          const pad = 4 / cam.zoom;
          ctx.strokeRect(b.minX - pad, b.minY - pad, b.maxX - b.minX + pad * 2, b.maxY - b.minY + pad * 2);
        }
        ctx.restore();
      }
    }

    // ── Selection bounding box + 8 resize / rotate / endpoint handles ─────
    if (selId) {
      const sel = byId.get(selId);
      if (sel) {
        const lw = 1.5 / cam.zoom;
        const handleSize = 8 / cam.zoom;
        const hotHandle = hoveredHandleRef.current;
        ctx.save();
        if (isConnectorElement(sel)) {
          const { start, end } = resolveConnectorEndpoints(sel, byId);
          for (const [which, pt, bound] of [
            ['start', start, Boolean(sel.startBinding)],
            ['end', end, Boolean(sel.endBinding)],
          ] as const) {
            const isHot = hotHandle === which;
            const r = isHot ? handleSize * 0.9 : handleSize * 0.65;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
            ctx.fillStyle = isHot ? '#38bdf8' : bound ? '#38bdf8' : '#f8fafc';
            ctx.fill();
            ctx.strokeStyle = isHot ? '#f8fafc' : '#0f172a';
            ctx.lineWidth = lw;
            ctx.stroke();
          }
        } else if (isShapeElement(sel)) {
          const pad = 6 / cam.zoom;
          const c = getShapeCenter(sel);
          const rot = sel.rotation ?? 0;

          ctx.save();
          if (rot) {
            ctx.translate(c.x, c.y);
            ctx.rotate(rot);
            ctx.translate(-c.x, -c.y);
          }
          ctx.strokeStyle = altHeldRef.current ? '#fbbf24' : '#38bdf8';
          ctx.lineWidth = lw;
          ctx.setLineDash([4 / cam.zoom, 4 / cam.zoom]);
          ctx.strokeRect(
            sel.x - pad,
            sel.y - pad,
            sel.w + pad * 2,
            sel.h + pad * 2,
          );
          ctx.setLineDash([]);

          // Rotation stalk line from top edge center
          ctx.beginPath();
          ctx.moveTo(sel.x + sel.w / 2, sel.y - pad);
          ctx.lineTo(sel.x + sel.w / 2, sel.y - pad - 24 / cam.zoom);
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
          ctx.stroke();
          ctx.restore();

          // Render all 8 resize handles + rotation knob in rotated world space
          const handles = getShapeHandles(sel, cam.zoom);
          for (const hp of handles) {
            const isHot = hotHandle === hp.handle;
            const accent = isHot ? '#f8fafc' : '#38bdf8';
            ctx.beginPath();
            if (hp.handle === 'rotate') {
              const r = isHot ? handleSize * 0.78 : handleSize * 0.56;
              ctx.arc(hp.pt.x, hp.pt.y, r, 0, Math.PI * 2);
              ctx.fillStyle = isHot ? '#38bdf8' : '#0f172a';
              ctx.strokeStyle = accent;
              ctx.lineWidth = lw;
              ctx.fill();
              ctx.stroke();
            } else {
              const s = isHot ? handleSize * 1.35 : handleSize;
              const isEdge = hp.handle.length === 1;
              ctx.fillStyle = isHot ? '#38bdf8' : '#0f172a';
              ctx.strokeStyle = accent;
              ctx.lineWidth = lw;
              if (isEdge) {
                ctx.arc(hp.pt.x, hp.pt.y, s * 0.48, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
              } else {
                ctx.fillRect(hp.pt.x - s / 2, hp.pt.y - s / 2, s, s);
                ctx.strokeRect(hp.pt.x - s / 2, hp.pt.y - s / 2, s, s);
              }
            }
          }
        } else {
          const b = sel.bounds;
          const pad = 6 / cam.zoom;
          ctx.strokeStyle = altHeldRef.current ? '#fbbf24' : '#38bdf8';
          ctx.lineWidth = lw;
          ctx.setLineDash([4 / cam.zoom, 4 / cam.zoom]);
          ctx.strokeRect(
            b.minX - pad,
            b.minY - pad,
            b.maxX - b.minX + pad * 2,
            b.maxY - b.minY + pad * 2,
          );
          ctx.setLineDash([]);
        }
        ctx.restore();
      }
    }

    // ── Live dimension / angle badge (drawing, resizing, rotating) ────────
    const badge = sizeBadgeRef.current;
    if (badge) {
      ctx.save();
      const fontPx = 11 / cam.zoom;
      ctx.font = `600 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      const metrics = ctx.measureText(badge.text);
      const padX = 7 / cam.zoom;
      const boxW = metrics.width + padX * 2;
      const boxH = 20 / cam.zoom;
      const bx = badge.x - boxW / 2;
      const by = badge.y + 12 / cam.zoom;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.6)';
      ctx.lineWidth = 1 / cam.zoom;
      if (typeof ctx.roundRect === 'function') {
        ctx.beginPath();
        ctx.roundRect(bx, by, boxW, boxH, 5 / cam.zoom);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillRect(bx, by, boxW, boxH);
        ctx.strokeRect(bx, by, boxW, boxH);
      }
      ctx.fillStyle = '#e0f2fe';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badge.text, badge.x, by + boxH / 2);
      ctx.restore();
    }

    ctx.restore();
  }, [buildElementMap, renderDraft]);

  const renderCursorLayer = useCallback(() => {
    const canvas = cursorCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = dprRef.current;
    const w   = vpWidthRef.current;
    const h   = vpHeightRef.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (!phoneConnectedRef.current) return;

    const cam      = cameraRef.current;
    const isAlt    = altHeldRef.current;
    const isMove   = modHeldRef.current || toolRef.current === 'select';
    const isHandle = hoveredHandleRef.current !== null;
    const isEraser = !isMove && !isAlt && toolRef.current === 'eraser';
    const { x, y } = cursorDisplayWorldRef.current;

    const penR  = isEraser ? Math.max(widthRef.current * 1.5, 8 / cam.zoom) : widthRef.current / 2;
    const minR  = 4 / cam.zoom;
    const ringR = Math.max(penR, minR);
    const ringColor = isAlt ? '#fbbf24' : isHandle ? '#38bdf8' : isMove ? '#38bdf8' : isEraser ? '#fb7185' : colorRef.current;

    const armStart = ringR * 1.25;
    const armEnd   = ringR * 2.5;
    const lw       = 1.5 / cam.zoom;

    ctx.save();
    ctx.translate(-cam.x * cam.zoom, -cam.y * cam.zoom);
    ctx.scale(cam.zoom, cam.zoom);

    ctx.lineWidth   = lw;
    ctx.strokeStyle = isAlt ? '#fbbf24' : isMove ? '#38bdf8' : isEraser ? 'rgba(251,113,133,0.85)' : 'rgba(248,250,252,0.85)';
    ctx.beginPath();
    ctx.moveTo(x - armEnd, y); ctx.lineTo(x - armStart, y);
    ctx.moveTo(x + armStart, y); ctx.lineTo(x + armEnd, y);
    ctx.moveTo(x, y - armEnd); ctx.lineTo(x, y - armStart);
    ctx.moveTo(x, y + armStart); ctx.lineTo(x, y + armEnd);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x, y, isHandle ? ringR * 1.35 : ringR, 0, Math.PI * 2);
    ctx.strokeStyle = ringColor;
    ctx.lineWidth   = isHandle ? lw * 1.4 : lw;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x, y, lw * 1.5, 0, Math.PI * 2);
    ctx.fillStyle = ringColor;
    ctx.fill();
    ctx.restore();
  }, []);

  // ── rAF-coalesced render scheduler & smooth cursor slide loop ────────────
  const runRenderFrame = useCallback((now: number) => {
    rafIdRef.current = null;
    const prevTs = lastFrameTsRef.current ?? now;
    const dtMs   = Math.min(100, Math.max(0.5, now - prevTs));
    lastFrameTsRef.current = now;

    let cursorAnimating = false;
    let edgeScrolling = false;

    const hasActiveRemoteMove =
      remotePrevNormRef.current.size > 0 && (modHeldRef.current || toolRef.current === 'select');
    const hasActiveLocalDraw =
      activeLocalRef.current !== null || activeLocalDraftRef.current !== null;
    const hasActiveRemoteDraw = activeRemoteRef.current.size > 0;

    if (hasActiveRemoteMove || hasActiveLocalDraw || hasActiveRemoteDraw) {
      const cam = cameraRef.current;
      const vw = vpWidthRef.current;
      const vh = vpHeightRef.current;
      const cur = cursorTargetWorldRef.current;
      const sx = (cur.x - cam.x) * cam.zoom;
      const sy = (cur.y - cam.y) * cam.zoom;

      let vx = 0;
      let vy = 0;

      if (hasActiveRemoteMove) {
        const res = computeEdgeScrollVelocity({
          mode: 'remote_move',
          screenX: sx,
          screenY: sy,
          viewportW: vw,
          viewportH: vh,
        });
        vx = res.vx;
        vy = res.vy;
      } else if (hasActiveLocalDraw) {
        const res = computeEdgeScrollVelocity({
          mode: 'local_draw',
          screenX: sx,
          screenY: sy,
          viewportW: vw,
          viewportH: vh,
        });
        vx = res.vx;
        vy = res.vy;
      } else if (hasActiveRemoteDraw) {
        for (const [strokeId, s] of activeRemoteRef.current.entries()) {
          const lastPt = s.points[s.points.length - 1];
          const res = computeEdgeScrollVelocity({
            mode: 'phone_draw',
            screenX: sx,
            screenY: sy,
            viewportW: vw,
            viewportH: vh,
            phoneStartNorm: remoteStartRawPointRef.current.get(strokeId),
            phoneCurNorm: remoteLastRawPointRef.current.get(strokeId),
            strokeDtMs: lastPt?.dt ?? 0,
            strokePointCount: s.points.length,
          });
          if (Math.abs(res.vx) > Math.abs(vx)) vx = res.vx;
          if (Math.abs(res.vy) > Math.abs(vy)) vy = res.vy;
        }
      }

      if (vx !== 0 || vy !== 0) {
        const dtSec = dtMs / 1000;
        const panDx = (vx * dtSec) / cam.zoom;
        const panDy = (vy * dtSec) / cam.zoom;
        cam.x += panDx;
        cam.y += panDy;
        cursorTargetWorldRef.current.x += panDx;
        cursorTargetWorldRef.current.y += panDy;
        cursorDisplayWorldRef.current.x += panDx;
        cursorDisplayWorldRef.current.y += panDy;
        windowCenterRef.current.x += panDx;
        windowCenterRef.current.y += panDy;

        const nextWp = cursorTargetWorldRef.current;
        for (const s of activeRemoteRef.current.values()) {
          const last = s.points[s.points.length - 1];
          if (!last || Math.hypot(nextWp.x - last.x, nextWp.y - last.y) >= 0.5) {
            const pt: StrokePoint = {
              x: nextWp.x,
              y: nextWp.y,
              p: last?.p ?? 0.5,
              dt: (last?.dt ?? 0) + dtMs,
            };
            s.points.push(pt);
            s.bounds = appendPointToBounds(s.bounds, pt);
          }
        }
        if (activeLocalRef.current) {
          const s = activeLocalRef.current;
          const last = s.points[s.points.length - 1];
          if (!last || Math.hypot(nextWp.x - last.x, nextWp.y - last.y) >= 0.5) {
            const pt: StrokePoint = {
              x: nextWp.x,
              y: nextWp.y,
              p: last?.p ?? 0.5,
              dt: Date.now() - s.createdAt,
            };
            s.points.push(pt);
            s.bounds = appendPointToBounds(s.bounds, pt);
          }
        }
        if (activeLocalDraftRef.current) {
          const d = activeLocalDraftRef.current;
          if (d.kind === 'shape') d.current = { ...nextWp };
          else d.end = snapLineEnd(d.start, nextWp, shiftHeldRef.current);
        }

        dirtyStaticRef.current = true;
        dirtyActiveRef.current = true;
        edgeScrolling = true;
      }
    }

    if (phoneConnectedRef.current) {
      const step = stepCursorPosition(
        cursorDisplayWorldRef.current,
        cursorTargetWorldRef.current,
        dtMs,
        {
          tauMs: settingsRef.current.cursorGlideMs,
          epsilon: 0.35 / Math.max(0.2, cameraRef.current.zoom),
        },
      );
      cursorDisplayWorldRef.current.x = step.x;
      cursorDisplayWorldRef.current.y = step.y;
      cursorAnimating = !step.settled;
    }

    if (dirtyStaticRef.current) {
      dirtyStaticRef.current = false;
      pendingAppendElsRef.current.length = 0;
      renderStaticLayer();
    } else if (pendingAppendElsRef.current.length > 0) {
      const pending = pendingAppendElsRef.current.splice(0);
      for (const el of pending) {
        appendElementToStaticLayer(el);
      }
    }

    if (dirtyActiveRef.current || cursorAnimating) {
      dirtyActiveRef.current = false;
      renderActiveLayer();
      renderCursorLayer();
    }

    if (
      cursorAnimating ||
      edgeScrolling ||
      dirtyStaticRef.current ||
      dirtyActiveRef.current ||
      pendingAppendElsRef.current.length > 0
    ) {
      rafIdRef.current = requestAnimationFrame(runRenderFrame);
    } else {
      lastFrameTsRef.current = null;
    }
  }, [renderStaticLayer, appendElementToStaticLayer, renderActiveLayer, renderCursorLayer]);

  const scheduleRender = useCallback((opts?: { static?: boolean; active?: boolean }) => {
    if (opts?.static) dirtyStaticRef.current = true;
    if (opts?.active) dirtyActiveRef.current = true;
    if (rafIdRef.current !== null) return;
    if (lastFrameTsRef.current === null) {
      lastFrameTsRef.current = performance.now();
    }
    rafIdRef.current = requestAnimationFrame(runRenderFrame);
  }, [runRenderFrame]);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  // ── Canvas resize ────────────────────────────────────────────────────────
  useEffect(() => {
    const handleResize = () => {
      const dpr = window.devicePixelRatio || 1;
      const w   = window.innerWidth;
      const h   = window.innerHeight;
      dprRef.current      = dpr;
      vpWidthRef.current  = w;
      vpHeightRef.current = h;

      for (const c of [staticCanvasRef.current, activeCanvasRef.current, cursorCanvasRef.current]) {
        if (!c) continue;
        c.width        = w * dpr;
        c.height       = h * dpr;
        c.style.width  = `${w}px`;
        c.style.height = `${h}px`;
      }
      if (!phoneConnectedRef.current) {
        const center = screenToWorld(w / 2, h / 2, cameraRef.current);
        cursorTargetWorldRef.current  = { ...center };
        cursorDisplayWorldRef.current = { ...center };
        windowCenterRef.current       = { ...center };
        needsWindowAlignRef.current   = false;
      }
      renderStaticLayer();
      renderActiveLayer();
      renderCursorLayer();
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [renderStaticLayer, renderActiveLayer, renderCursorLayer]);

  // ── Flush unsaved changes on tab close / hide / unmount ──────────────────
  useEffect(() => {
    const onBeforeUnload = () => flushSave(true);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushSave(true);
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('pagehide', onBeforeUnload);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('pagehide', onBeforeUnload);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      flushSave(true);
    };
  }, [flushSave]);

  // ── Actions: Undo / Redo / Delete / Clear / Export / Bg / Label ───────────
  const selectElement = useCallback((id: string | null) => {
    selectedIdRef.current = id;
    setSelectedId(id);
    scheduleRender({ active: true });
  }, [scheduleRender]);

  // Load page from SQLite when entering /draw (with strict loadedPageIdRef & smart auto-fit)
  useEffect(() => {
    if (route !== '/draw' || authChecking || !authUser) return;
    let cancelled = false;
    loadedPageIdRef.current = null;
    elementsDirtyRef.current = false;
    metaDirtyRef.current = false;

    const applyPageData = (
      pageId: string,
      title: string,
      bg: BackgroundType,
      cam: Camera | null | undefined,
      els: BoardElement[],
      serverUpdatedAt: number,
    ) => {
      elementsRef.current = els;
      setActivePageTitle(title || 'Untitled');
      setPageTitleDraft(title || 'Untitled');
      const nextBg =
        bg === 'dots' || bg === 'grid' || bg === 'lined' || bg === 'plain'
          ? bg
          : settingsRef.current.defaultBgType;
      bgTypeRef.current = nextBg;
      setBgType(nextBg);

      let nextCam: Camera =
        cam && typeof cam.x === 'number' && typeof cam.y === 'number' && typeof cam.zoom === 'number'
          ? { ...cam }
          : { x: 0, y: 0, zoom: 1 };

      // Smart auto-fit: if saved camera drifted completely away from the notes, show the notes!
      if (els.length > 0) {
        const b = computeBoardBounds(els);
        if (b) {
          const vw = vpWidthRef.current / Math.max(0.05, nextCam.zoom);
          const vh = vpHeightRef.current / Math.max(0.05, nextCam.zoom);
          const visible = !(
            b.maxX < nextCam.x ||
            b.minX > nextCam.x + vw ||
            b.maxY < nextCam.y ||
            b.minY > nextCam.y + vh
          );
          if (!visible) {
            const fitted = computeFitCamera(els, vpWidthRef.current, vpHeightRef.current);
            if (fitted) {
              nextCam = fitted;
              pushToast({ message: 'Moved view to show your saved notes', tone: 'info' }, 3800);
            }
          }
        }
      }

      cameraRef.current = nextCam;
      const pct = Math.round(nextCam.zoom * 100);
      lastZoomPctRef.current = pct;
      setZoomPct(pct);

      loadedPageIdRef.current = pageId;
      historyRef.current = new CommandHistory();
      syncHistoryFlags();
      selectElement(null);
      setSaveStatus('saved');
      updateOffscreenFlag();
      scheduleRender({ static: true, active: true });

      // Offer 1-click recovery if a newer per-page offline draft exists
      const draft = loadPageDraftLocal(pageId);
      if (draft && draft.savedAt > serverUpdatedAt + 1000 && draft.elements.length > 0) {
        pushToast(
          {
            message: `Unsaved offline draft found (${draft.elements.length} items)`,
            tone: 'warning',
            actionLabel: 'Recover',
            onAction: () => {
              elementsRef.current = draft.elements;
              if (draft.camera) cameraRef.current = draft.camera;
              if (draft.bgType) {
                bgTypeRef.current = draft.bgType;
                setBgType(draft.bgType);
              }
              scheduleRender({ static: true, active: true });
              scheduleSave('elements');
              pushToast({ message: 'Draft recovered & saving to SQLite', tone: 'success' });
            },
          },
          10_000,
        );
      } else if (draft) {
        clearPageDraftLocal(pageId);
      }
    };

    const load = async () => {
      let targetPageId = activePageIdRef.current;
      if (!targetPageId) {
        try {
          const nbs = await fetchNotebooks();
          const firstPage = nbs?.[0]?.pages?.[0];
          if (firstPage?.id) {
            targetPageId = firstPage.id;
            if (!cancelled) {
              setActivePageId(firstPage.id);
              activePageIdRef.current = firstPage.id;
              try {
                window.history.replaceState({}, '', `/draw?page=${encodeURIComponent(firstPage.id)}`);
              } catch { /* ignore */ }
            }
          }
        } catch { /* handled below */ }
      }
      if (!targetPageId || cancelled) return;
      try {
        const pg = await fetchPageApi(targetPageId);
        if (cancelled) return;
        applyPageData(
          pg.id,
          pg.title,
          pg.bgType,
          pg.camera,
          Array.isArray(pg.elements) ? pg.elements : [],
          pg.updatedAt || 0,
        );
      } catch {
        if (cancelled) return;
        // Fallback safely to per-page offline draft without overwriting SQLite!
        const draft = loadPageDraftLocal(targetPageId);
        if (draft) {
          elementsRef.current = draft.elements;
          cameraRef.current = draft.camera || { x: 0, y: 0, zoom: 1 };
          bgTypeRef.current = draft.bgType || settingsRef.current.defaultBgType;
          setBgType(bgTypeRef.current);
          scheduleRender({ static: true, active: true });
        }
        setSaveStatus('error');
        pushToast({ message: 'Offline: could not reach SQLite backend', tone: 'warning' }, 5000);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [route, activePageId, authChecking, authUser, scheduleRender, syncHistoryFlags, selectElement, updateOffscreenFlag, pushToast, scheduleSave]);

  const undo = useCallback(() => {
    if (!historyRef.current.undo(elementsRef.current)) return;
    if (selectedIdRef.current && !elementsRef.current.some((e) => e.id === selectedIdRef.current)) {
      selectedIdRef.current = null;
      setSelectedId(null);
    }
    syncHistoryFlags();
    scheduleRender({ static: true, active: true });
    scheduleSave();
  }, [syncHistoryFlags, scheduleRender, scheduleSave]);

  const redo = useCallback(() => {
    if (!historyRef.current.redo(elementsRef.current)) return;
    syncHistoryFlags();
    scheduleRender({ static: true, active: true });
    scheduleSave();
  }, [syncHistoryFlags, scheduleRender, scheduleSave]);

  const deleteSelected = useCallback(() => {
    const id = selectedIdRef.current;
    if (!id) return;
    const idx = elementsRef.current.findIndex((e) => e.id === id);
    if (idx === -1) return;
    const [removed] = elementsRef.current.splice(idx, 1);
    historyRef.current.push({ type: 'erase', removed: [{ index: idx, element: removed }] });
    selectedIdRef.current = null;
    setSelectedId(null);
    syncHistoryFlags();
    scheduleRender({ static: true, active: true });
    scheduleSave();
  }, [syncHistoryFlags, scheduleRender, scheduleSave]);

  const clearBoard = useCallback(() => {
    if (elementsRef.current.length > 0) {
      historyRef.current.push({ type: 'clear', previous: [...elementsRef.current] });
      syncHistoryFlags();
    }
    elementsRef.current = [];
    pendingAppendElsRef.current.length = 0;
    activeLocalRef.current = null;
    activeLocalDraftRef.current = null;
    activeRemoteRef.current.clear();
    activeRemoteDraftRef.current.clear();
    erasingLocalRef.current = null;
    erasingRemoteRef.current.clear();
    remotePrevNormRef.current.clear();
    remoteSmoothNormRef.current.clear();
    remoteLastRawPointRef.current.clear();
    remoteMoveMetaRef.current.clear();
    remoteDragRef.current = null;
    alignmentGuidesRef.current = [];
    sizeBadgeRef.current = null;
    hoveredHandleRef.current = null;
    hoveredElIdRef.current = null;
    selectedIdRef.current = null;
    setSelectedId(null);
    setEditingElId(null);
    scheduleRender({ static: true, active: true });
    scheduleSave();
  }, [syncHistoryFlags, scheduleRender, scheduleSave]);

  const cycleBg = useCallback(() => {
    const order: BackgroundType[] = ['dots', 'grid', 'lined', 'plain'];
    const next = order[(order.indexOf(bgTypeRef.current) + 1) % order.length];
    bgTypeRef.current = next;
    setBgType(next);
    scheduleRender({ static: true });
    scheduleSave('meta');
  }, [scheduleRender, scheduleSave]);

  const togglePaperTheme = useCallback(() => {
    const nextTheme = (settingsRef.current.paperTheme === 'light' ? 'dark' : 'light') as 'dark' | 'light';
    const nextSettings = { ...settingsRef.current, paperTheme: nextTheme };
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    saveSettings(nextSettings);
    if (nextTheme === 'light' && colorRef.current === '#f8fafc') {
      setColor('#1e293b');
    } else if (nextTheme === 'dark' && colorRef.current === '#1e293b') {
      setColor('#f8fafc');
    }
    scheduleRender({ static: true, active: true });
  }, [scheduleRender]);

  const eraseAtPoint = useCallback((wp: Point2D, buffer: ErasedEntry[]) => {
    const radius = Math.max(widthRef.current * 1.5, 8 / cameraRef.current.zoom);
    const byId   = buildElementMap();
    let erased   = false;
    for (let i = elementsRef.current.length - 1; i >= 0; i--) {
      const el = elementsRef.current[i];
      if (hitTestElement(el, wp, radius, byId)) {
        elementsRef.current.splice(i, 1);
        buffer.push({ index: i, element: el });
        if (selectedIdRef.current === el.id) {
          selectedIdRef.current = null;
          setSelectedId(null);
        }
        erased = true;
      }
    }
    if (erased) {
      scheduleRender({ static: true, active: true });
    }
  }, [buildElementMap, scheduleRender]);

  const commitElementLabel = useCallback((elId: string, nextLabel: string) => {
    setEditingElId(null);
    const idx = elementsRef.current.findIndex((e) => e.id === elId);
    if (idx === -1) return;
    const prev = elementsRef.current[idx];
    if (!isShapeElement(prev) && !isConnectorElement(prev)) return;
    const clean = nextLabel.trim();
    if ((prev.label ?? '') === clean) return;
    const updated: BoardElement = { ...prev, label: clean || undefined };
    elementsRef.current[idx] = updated;
    historyRef.current.push({ type: 'patch', patches: [{ before: prev, after: updated }] });
    syncHistoryFlags();
    scheduleRender({ static: true, active: true });
    scheduleSave();
  }, [syncHistoryFlags, scheduleRender, scheduleSave]);

  const setElementStrokeStyle = useCallback((nextStyle: StrokeStyle) => {
    strokeStyleRef.current = nextStyle;
    setStrokeStyle(nextStyle);

    const id = selectedIdRef.current;
    if (!id) return;
    const idx = elementsRef.current.findIndex((e) => e.id === id);
    if (idx === -1) return;
    const prev = elementsRef.current[idx];
    if (!isShapeElement(prev) && !isConnectorElement(prev)) return;
    const next: BoardElement = { ...prev, strokeStyle: nextStyle };
    elementsRef.current[idx] = next;
    historyRef.current.push({ type: 'patch', patches: [{ before: prev, after: next }] });
    syncHistoryFlags();
    scheduleRender({ static: true, active: true });
    scheduleSave();
  }, [syncHistoryFlags, scheduleRender, scheduleSave]);

  const setElementShapeFill = useCallback((nextFill: string | undefined) => {
    shapeFillRef.current = nextFill;
    setShapeFill(nextFill);

    const id = selectedIdRef.current;
    if (!id) return;
    const idx = elementsRef.current.findIndex((e) => e.id === id);
    if (idx === -1) return;
    const prev = elementsRef.current[idx];
    if (!isShapeElement(prev)) return;
    const next: ShapeElement = { ...prev, fill: nextFill };
    elementsRef.current[idx] = next;
    historyRef.current.push({ type: 'patch', patches: [{ before: prev, after: next }] });
    syncHistoryFlags();
    scheduleRender({ static: true, active: true });
    scheduleSave();
  }, [syncHistoryFlags, scheduleRender, scheduleSave]);

  const toggleSelectedConnectorVariant = useCallback(() => {
    const id = selectedIdRef.current;
    if (!id) return;
    const idx = elementsRef.current.findIndex((e) => e.id === id);
    if (idx === -1) return;
    const prev = elementsRef.current[idx];
    if (!isConnectorElement(prev)) return;
    const next: ConnectorElement = {
      ...prev,
      variant: prev.variant === 'arrow' ? 'line' : 'arrow',
    };
    elementsRef.current[idx] = next;
    historyRef.current.push({ type: 'patch', patches: [{ before: prev, after: next }] });
    syncHistoryFlags();
    scheduleRender({ static: true, active: true });
    scheduleSave();
  }, [syncHistoryFlags, scheduleRender, scheduleSave]);

  const flipSelectedConnector = useCallback(() => {
    const id = selectedIdRef.current;
    if (!id) return;
    const idx = elementsRef.current.findIndex((e) => e.id === id);
    if (idx === -1) return;
    const prev = elementsRef.current[idx];
    if (!isConnectorElement(prev)) return;
    const swapped: ConnectorElement = {
      ...prev,
      start: prev.end,
      end: prev.start,
      startBinding: prev.endBinding ?? null,
      endBinding: prev.startBinding ?? null,
    };
    swapped.bounds = computeConnectorBounds(swapped);
    elementsRef.current[idx] = swapped;
    syncBoundConnectors(elementsRef.current);
    const after = elementsRef.current[idx];
    historyRef.current.push({ type: 'patch', patches: [{ before: prev, after }] });
    syncHistoryFlags();
    scheduleRender({ static: true, active: true });
    scheduleSave();
  }, [syncHistoryFlags, scheduleRender, scheduleSave]);

  const toggleSelectedConnectorRouting = useCallback(() => {
    const order: ConnectorRouting[] = ['straight', 'orthogonal', 'curved'];
    const nextRouting: ConnectorRouting = order[(order.indexOf(connRoutingRef.current) + 1) % order.length];
    connRoutingRef.current = nextRouting;
    setConnRouting(nextRouting);

    const id = selectedIdRef.current;
    if (!id) return;
    const idx = elementsRef.current.findIndex((e) => e.id === id);
    if (idx === -1) return;
    const prev = elementsRef.current[idx];
    if (!isConnectorElement(prev)) return;
    const next: ConnectorElement = {
      ...prev,
      routing: nextRouting,
      bounds: computeConnectorBounds({ ...prev, routing: nextRouting }),
    };
    elementsRef.current[idx] = next;
    historyRef.current.push({ type: 'patch', patches: [{ before: prev, after: next }] });
    syncHistoryFlags();
    scheduleRender({ static: true, active: true });
    scheduleSave();
  }, [syncHistoryFlags, scheduleRender, scheduleSave]);

  const setSelectedConnectorRouting = useCallback((nextRouting: ConnectorRouting) => {
    connRoutingRef.current = nextRouting;
    setConnRouting(nextRouting);
    const id = selectedIdRef.current;
    if (!id) return;
    const idx = elementsRef.current.findIndex((e) => e.id === id);
    if (idx === -1) return;
    const prev = elementsRef.current[idx];
    if (!isConnectorElement(prev) || prev.routing === nextRouting) return;
    const next: ConnectorElement = {
      ...prev,
      routing: nextRouting,
      bounds: computeConnectorBounds({ ...prev, routing: nextRouting }),
    };
    elementsRef.current[idx] = next;
    historyRef.current.push({ type: 'patch', patches: [{ before: prev, after: next }] });
    syncHistoryFlags();
    scheduleRender({ static: true, active: true });
    scheduleSave();
  }, [syncHistoryFlags, scheduleRender, scheduleSave]);

  const toggleSelectedConnectorStartArrow = useCallback(() => {
    const id = selectedIdRef.current;
    if (!id) return;
    const idx = elementsRef.current.findIndex((e) => e.id === id);
    if (idx === -1) return;
    const prev = elementsRef.current[idx];
    if (!isConnectorElement(prev)) return;
    const next: ConnectorElement = {
      ...prev,
      variant: 'arrow',
      startArrow: !prev.startArrow,
    };
    elementsRef.current[idx] = next;
    historyRef.current.push({ type: 'patch', patches: [{ before: prev, after: next }] });
    syncHistoryFlags();
    scheduleRender({ static: true, active: true });
    scheduleSave();
  }, [syncHistoryFlags, scheduleRender, scheduleSave]);

  const setSelectedShapeKind = useCallback((nextKind: ShapeKind) => {
    const id = selectedIdRef.current;
    if (!id) return;
    const idx = elementsRef.current.findIndex((e) => e.id === id);
    if (idx === -1) return;
    const prev = elementsRef.current[idx];
    if (!isShapeElement(prev) || prev.shape === nextKind) return;
    const next: ShapeElement = {
      ...prev,
      shape: nextKind,
      bounds: computeShapeBounds({ ...prev, shape: nextKind } as ShapeElement),
    };
    elementsRef.current[idx] = next;
    syncBoundConnectors(elementsRef.current);
    historyRef.current.push({ type: 'patch', patches: [{ before: prev, after: next }] });
    syncHistoryFlags();
    scheduleRender({ static: true, active: true });
    scheduleSave();
  }, [syncHistoryFlags, scheduleRender, scheduleSave]);

  const toggleSelectedCornerRadius = useCallback(() => {
    const nextR = cornerRadiusRef.current > 0 ? 0 : 10;
    cornerRadiusRef.current = nextR;
    setCornerRadius(nextR);
    const id = selectedIdRef.current;
    if (!id) return;
    const idx = elementsRef.current.findIndex((e) => e.id === id);
    if (idx === -1) return;
    const prev = elementsRef.current[idx];
    if (!isShapeElement(prev) || prev.shape !== 'rect') return;
    const elNextR = (prev.cornerRadius ?? 10) > 0 ? 0 : 10;
    cornerRadiusRef.current = elNextR;
    setCornerRadius(elNextR);
    const next: ShapeElement = { ...prev, cornerRadius: elNextR };
    elementsRef.current[idx] = next;
    historyRef.current.push({ type: 'patch', patches: [{ before: prev, after: next }] });
    syncHistoryFlags();
    scheduleRender({ static: true, active: true });
    scheduleSave();
  }, [syncHistoryFlags, scheduleRender, scheduleSave]);

  const applyColor = useCallback((nextColor: string) => {
    colorRef.current = nextColor;
    setColor(nextColor);
    const id = selectedIdRef.current;
    if (!id) return;
    const idx = elementsRef.current.findIndex((e) => e.id === id);
    if (idx === -1) return;
    const prev = elementsRef.current[idx];
    if (prev.color === nextColor) return;
    const next: BoardElement = { ...prev, color: nextColor };
    elementsRef.current[idx] = next;
    historyRef.current.push({ type: 'patch', patches: [{ before: prev, after: next }] });
    syncHistoryFlags();
    scheduleRender({ static: true, active: true });
    scheduleSave();
  }, [syncHistoryFlags, scheduleRender, scheduleSave]);

  const applyWidth = useCallback((nextWidth: number) => {
    widthRef.current = nextWidth;
    setWidth(nextWidth);
    const id = selectedIdRef.current;
    if (!id) return;
    const idx = elementsRef.current.findIndex((e) => e.id === id);
    if (idx === -1) return;
    const prev = elementsRef.current[idx];
    if (isStrokeElement(prev)) {
      if (prev.baseWidth === nextWidth) return;
      const next: Stroke = { ...prev, baseWidth: nextWidth };
      elementsRef.current[idx] = next;
      historyRef.current.push({ type: 'patch', patches: [{ before: prev, after: next }] });
    } else {
      const sw = Math.max(2, nextWidth * 0.6);
      if (prev.strokeWidth === sw) return;
      const next: BoardElement = { ...prev, strokeWidth: sw };
      elementsRef.current[idx] = next;
      historyRef.current.push({ type: 'patch', patches: [{ before: prev, after: next }] });
    }
    syncHistoryFlags();
    scheduleRender({ static: true, active: true });
    scheduleSave();
  }, [syncHistoryFlags, scheduleRender, scheduleSave]);

  const duplicateSelected = useCallback(() => {
    const id = selectedIdRef.current;
    if (!id) return;
    const orig = elementsRef.current.find((e) => e.id === id);
    if (!orig) return;
    const prefix = isShapeElement(orig) ? 'sh' : isConnectorElement(orig) ? 'cn' : 'd';
    const newId = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let copy = translateElement(orig, 24, 24);
    if (isConnectorElement(copy)) {
      copy = { ...copy, id: newId, startBinding: null, endBinding: null, createdAt: Date.now() };
    } else {
      copy = { ...copy, id: newId, createdAt: Date.now() };
    }
    elementsRef.current.push(copy);
    historyRef.current.push({ type: 'add', element: copy });
    selectElement(copy.id);
    syncHistoryFlags();
    scheduleRender({ static: true, active: true });
    scheduleSave();
  }, [selectElement, syncHistoryFlags, scheduleRender, scheduleSave]);

  const nudgeSelected = useCallback((dx: number, dy: number) => {
    const id = selectedIdRef.current;
    if (!id) return;
    const idx = elementsRef.current.findIndex((e) => e.id === id);
    if (idx === -1) return;
    const prev = elementsRef.current[idx];
    const snaps = collectElementSnapshots(elementsRef.current, prev);
    let moved = translateElement(prev, dx, dy);
    if (isConnectorElement(moved)) {
      moved = { ...moved, startBinding: null, endBinding: null };
    }
    elementsRef.current[idx] = moved;
    syncBoundConnectors(elementsRef.current);
    const patches: ElementPatch[] = [];
    for (const [sid, before] of snaps.entries()) {
      const after = elementsRef.current.find((el) => el.id === sid);
      if (after && after !== before) patches.push({ before, after });
    }
    if (patches.length > 0) {
      historyRef.current.push({ type: 'patch', patches });
      syncHistoryFlags();
      scheduleRender({ static: true, active: true });
      scheduleSave();
    }
  }, [syncHistoryFlags, scheduleRender, scheduleSave]);

  const reorderSelected = useCallback((dir: 'forward' | 'backward') => {
    const id = selectedIdRef.current;
    if (!id) return;
    const els = elementsRef.current;
    const idx = els.findIndex((e) => e.id === id);
    if (idx === -1) return;
    const targetIdx = dir === 'forward' ? Math.min(els.length - 1, idx + 1) : Math.max(0, idx - 1);
    if (targetIdx === idx) return;
    const [el] = els.splice(idx, 1);
    els.splice(targetIdx, 0, el);
    setUiTick((t) => t + 1);
    scheduleRender({ static: true, active: true });
    scheduleSave();
  }, [scheduleRender, scheduleSave]);

  const exportPng = useCallback(() => {
    const elements = elementsRef.current;
    const bounds   = computeBoardBounds(elements);
    const pad      = 48;
    const worldX   = bounds ? bounds.minX - pad : cameraRef.current.x;
    const worldY   = bounds ? bounds.minY - pad : cameraRef.current.y;
    const worldW   = bounds ? bounds.maxX - bounds.minX + pad * 2 : vpWidthRef.current / cameraRef.current.zoom;
    const worldH   = bounds ? bounds.maxY - bounds.minY + pad * 2 : vpHeightRef.current / cameraRef.current.zoom;

    const maxDim = 4096;
    const scale  = Math.min(2, maxDim / Math.max(1, worldW, worldH));
    const canvas = document.createElement('canvas');
    canvas.width  = Math.max(1, Math.round(worldW * scale));
    canvas.height = Math.max(1, Math.round(worldH * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const theme = settingsRef.current.paperTheme;
    ctx.fillStyle = theme === 'light' ? '#f7f4eb' : '#06090f';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const byId = buildElementMap();
    ctx.save();
    ctx.scale(scale, scale);
    ctx.translate(-worldX, -worldY);
    for (const el of elements) {
      renderBoardElement(ctx, el, byId, strokePathCacheRef.current, theme);
    }
    ctx.restore();

    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a   = document.createElement('a');
      a.href     = url;
      a.download = `scripta-${new Date().toISOString().slice(0, 10)}.png`;
      a.click();
      URL.revokeObjectURL(url);
    }, 'image/png');
  }, [buildElementMap]);

  const resetView = useCallback(() => {
    cameraRef.current = { x: 0, y: 0, zoom: 1 };
    const center = screenToWorld(
      vpWidthRef.current / 2, vpHeightRef.current / 2, cameraRef.current
    );
    cursorTargetWorldRef.current  = { ...center };
    cursorDisplayWorldRef.current = { ...center };
    windowCenterRef.current       = { ...center };
    needsWindowAlignRef.current   = false;
    lastZoomPctRef.current = 100;
    setZoomPct(100);
    scheduleRender({ static: true, active: true });
    scheduleSave('meta');
  }, [scheduleRender, scheduleSave]);

  const autoPanToWorldPoint = useCallback((pt: Point2D, margin = 56): boolean => {
    const cam    = cameraRef.current;
    const w      = vpWidthRef.current;
    const h      = vpHeightRef.current;
    const sx     = (pt.x - cam.x) * cam.zoom;
    const sy     = (pt.y - cam.y) * cam.zoom;
    let panned   = false;

    if (sx < margin)           { cam.x -= (margin - sx) / cam.zoom; panned = true; }
    else if (sx > w - margin)  { cam.x += (sx - (w - margin)) / cam.zoom; panned = true; }
    if (sy < margin)           { cam.y -= (margin - sy) / cam.zoom; panned = true; }
    else if (sy > h - margin)  { cam.y += (sy - (h - margin)) / cam.zoom; panned = true; }
    return panned;
  }, []);

  const clampCursorIntoViewportOnPan = useCallback(() => {
    if (!phoneConnectedRef.current) return;
    const cam    = cameraRef.current;
    const w      = vpWidthRef.current;
    const h      = vpHeightRef.current;
    const pad    = Math.min(48, Math.min(w, h) * 0.1) / cam.zoom;
    const minX   = cam.x + pad;
    const maxX   = cam.x + w / cam.zoom - pad;
    const minY   = cam.y + pad;
    const maxY   = cam.y + h / cam.zoom - pad;
    const cur    = cursorTargetWorldRef.current;
    const clampedX = Math.min(Math.max(cur.x, minX), maxX);
    const clampedY = Math.min(Math.max(cur.y, minY), maxY);
    if (clampedX !== cur.x || clampedY !== cur.y) {
      cursorTargetWorldRef.current  = { x: clampedX, y: clampedY };
      cursorDisplayWorldRef.current = { x: clampedX, y: clampedY };
      windowCenterRef.current       = { x: clampedX, y: clampedY };
      needsWindowAlignRef.current   = true;
    }
  }, []);

  const zoomToFit = useCallback(() => {
    const fitted = computeFitCamera(elementsRef.current, vpWidthRef.current, vpHeightRef.current);
    if (!fitted) {
      resetView();
      return;
    }
    cameraRef.current = fitted;
    const pct = Math.round(fitted.zoom * 100);
    lastZoomPctRef.current = pct;
    setZoomPct(pct);
    clampCursorIntoViewportOnPan();
    scheduleRender({ static: true, active: true });
    scheduleSave('meta');
  }, [resetView, clampCursorIntoViewportOnPan, scheduleRender, scheduleSave]);

  const zoomBy = useCallback((factor: number) => {
    const cam = cameraRef.current;
    const cx = vpWidthRef.current / 2;
    const cy = vpHeightRef.current / 2;
    const wb = screenToWorld(cx, cy, cam);
    const nextZoom = Math.min(4, Math.max(0.2, cam.zoom * factor));
    cam.zoom = nextZoom;
    cam.x = wb.x - cx / nextZoom;
    cam.y = wb.y - cy / nextZoom;
    const pct = Math.round(nextZoom * 100);
    lastZoomPctRef.current = pct;
    setZoomPct(pct);
    clampCursorIntoViewportOnPan();
    scheduleRender({ static: true, active: true });
    scheduleSave('meta');
  }, [clampCursorIntoViewportOnPan, scheduleRender, scheduleSave]);

  const moveCursorBy = useCallback((dx: number, dy: number) => {
    cursorTargetWorldRef.current.x += dx;
    cursorTargetWorldRef.current.y += dy;
    windowCenterRef.current.x      += dx;
    windowCenterRef.current.y      += dy;
    needsWindowAlignRef.current     = true;

    const cam = cameraRef.current;
    const sx = (cursorTargetWorldRef.current.x - cam.x) * cam.zoom;
    const sy = (cursorTargetWorldRef.current.y - cam.y) * cam.zoom;
    const overUi =
      typeof document !== 'undefined' &&
      Boolean(document.elementFromPoint(sx, sy)?.closest('[data-scripta-ui="true"]'));

    // Don't scroll canvas when Ctrl+hovering over top/floating UI menus
    const margin = (modHeldRef.current || toolRef.current === 'select') ? 6 : 56;
    const panned = overUi ? false : autoPanToWorldPoint(cursorTargetWorldRef.current, margin);
    scheduleRender({ static: panned, active: true });
  }, [autoPanToWorldPoint, scheduleRender]);

  const cancelRemoteDrawStrokes = useCallback((convertToMove: boolean) => {
    for (const strokeId of [...activeRemoteRef.current.keys()]) {
      const drawNorm = remotePrevNormRef.current.get(drawKey(strokeId));
      activeRemoteRef.current.delete(strokeId);
      remotePrevNormRef.current.delete(drawKey(strokeId));
      remoteSmoothNormRef.current.delete(strokeId);
      remoteLastRawPointRef.current.delete(strokeId);
      remoteStartRawPointRef.current.delete(strokeId);
      if (convertToMove && drawNorm) {
        remotePrevNormRef.current.set(strokeId, drawNorm);
      }
    }
    for (const strokeId of [...activeRemoteDraftRef.current.keys()]) {
      const drawNorm = remotePrevNormRef.current.get(drawKey(strokeId));
      activeRemoteDraftRef.current.delete(strokeId);
      remotePrevNormRef.current.delete(drawKey(strokeId));
      remoteSmoothNormRef.current.delete(strokeId);
      remoteLastRawPointRef.current.delete(strokeId);
      remoteStartRawPointRef.current.delete(strokeId);
      if (convertToMove && drawNorm) {
        remotePrevNormRef.current.set(strokeId, drawNorm);
      }
    }
    for (const [strokeId, erased] of erasingRemoteRef.current.entries()) {
      const drawNorm = remotePrevNormRef.current.get(drawKey(strokeId));
      remotePrevNormRef.current.delete(drawKey(strokeId));
      remoteSmoothNormRef.current.delete(strokeId);
      remoteLastRawPointRef.current.delete(strokeId);
      if (erased.length > 0) {
        historyRef.current.push({ type: 'erase', removed: erased });
        syncHistoryFlags();
        scheduleSave();
      }
      if (convertToMove && drawNorm) {
        remotePrevNormRef.current.set(strokeId, drawNorm);
      }
    }
    erasingRemoteRef.current.clear();
    snapPreviewRef.current = null;
    scheduleRender({ active: true });
  }, [syncHistoryFlags, scheduleSave, scheduleRender]);

  const commitRemoteDrag = useCallback((strokeId?: string) => {
    const rDrag = remoteDragRef.current;
    if (!rDrag) return;
    if (strokeId && rDrag.strokeId !== strokeId) return;
    remoteDragRef.current = null;
    alignmentGuidesRef.current = [];
    sizeBadgeRef.current = null;
    snapPreviewRef.current = null;

    const patches: ElementPatch[] = [];
    if (rDrag.kind === 'endpoint') {
      const after = elementsRef.current.find((el) => el.id === rDrag.elementId);
      if (after && after !== rDrag.origConn) {
        patches.push({ before: rDrag.origConn, after });
      }
    } else {
      for (const [id, before] of rDrag.snapshots.entries()) {
        const after = elementsRef.current.find((el) => el.id === id);
        if (after && after !== before) {
          patches.push({ before, after });
        }
      }
    }
    if (patches.length > 0) {
      historyRef.current.push({ type: 'patch', patches });
      syncHistoryFlags();
      scheduleSave();
    }
    scheduleRender({ static: true, active: true });
  }, [syncHistoryFlags, scheduleSave, scheduleRender]);

  const revertRemoteDrag = useCallback((strokeId?: string) => {
    const rDrag = remoteDragRef.current;
    if (!rDrag) return;
    if (strokeId && rDrag.strokeId !== strokeId) return;
    remoteDragRef.current = null;
    alignmentGuidesRef.current = [];
    sizeBadgeRef.current = null;
    snapPreviewRef.current = null;

    if (rDrag.kind === 'endpoint') {
      const idx = elementsRef.current.findIndex((el) => el.id === rDrag.elementId);
      if (idx !== -1) elementsRef.current[idx] = rDrag.origConn;
    } else {
      for (const [id, before] of rDrag.snapshots.entries()) {
        const idx = elementsRef.current.findIndex((el) => el.id === id);
        if (idx !== -1) elementsRef.current[idx] = before;
      }
    }
    scheduleRender({ static: true, active: true });
  }, [scheduleRender]);

  const updateHoverTarget = useCallback((wp: Point2D, hitRadiusScreenPx: number): boolean => {
    const cam = cameraRef.current;
    const byId = buildElementMap();
    let nextHandle: ResizeHandle | 'rotate' | 'start' | 'end' | null = null;
    let nextElId: string | null = null;
    let nextCursor: string | null = null;

    if (toolRef.current === 'select' || altHeldRef.current) {
      const sel = selectedIdRef.current ? byId.get(selectedIdRef.current) : undefined;
      if (sel && isShapeElement(sel)) {
        const h = hitShapeHandle(sel, wp, cam.zoom, hitRadiusScreenPx);
        if (h) {
          nextHandle = h;
          nextCursor = cursorForHandle(h, sel.rotation ?? 0);
        }
      } else if (sel && isConnectorElement(sel)) {
        const { start, end } = resolveConnectorEndpoints(sel, byId);
        const endHitR = hitRadiusScreenPx / Math.max(0.1, cam.zoom);
        if (Math.hypot(wp.x - start.x, wp.y - start.y) <= endHitR) {
          nextHandle = 'start';
          nextCursor = 'grab';
        } else if (Math.hypot(wp.x - end.x, wp.y - end.y) <= endHitR) {
          nextHandle = 'end';
          nextCursor = 'grab';
        }
      }

      if (!nextHandle && toolRef.current === 'select') {
        const hitR = 8 / Math.max(0.1, cam.zoom);
        for (let i = elementsRef.current.length - 1; i >= 0; i--) {
          if (hitTestElement(elementsRef.current[i], wp, hitR, byId)) {
            nextElId = elementsRef.current[i].id;
            nextCursor = 'move';
            break;
          }
        }
      }
    }

    const changed =
      hoveredHandleRef.current !== nextHandle ||
      hoveredElIdRef.current !== nextElId;
    hoveredHandleRef.current = nextHandle;
    hoveredElIdRef.current = nextElId;
    if (!phoneConnectedRef.current) {
      setHoverCursor(nextCursor);
    }
    return changed;
  }, [buildElementMap]);

  const enterMoveMode = useCallback(() => {
    if (modHeldRef.current) return;
    modHeldRef.current = true;
    setModHeld(true);
    cancelRemoteDrawStrokes(true);
    sendToMobile('desktop.cursor', { mode: 'move', action: 'move' });
    scheduleRender({ active: true });
  }, [cancelRemoteDrawStrokes, sendToMobile, scheduleRender]);

  const exitMoveMode = useCallback(() => {
    if (!modHeldRef.current) return;
    modHeldRef.current = false;
    setModHeld(false);
    remotePrevNormRef.current.clear();
    remoteSmoothNormRef.current.clear();
    remoteLastRawPointRef.current.clear();
    remoteStartRawPointRef.current.clear();
    sendToMobile(
      'desktop.cursor',
      altHeldRef.current ? { mode: 'move', action: 'drag' } : { mode: 'draw' },
    );
    scheduleRender({ active: true });
  }, [sendToMobile, scheduleRender]);

  const enterAltMode = useCallback(() => {
    if (altHeldRef.current) return;
    altHeldRef.current = true;
    setAltHeld(true);
    cancelRemoteDrawStrokes(true);
    sendToMobile('desktop.cursor', { mode: 'move', action: 'drag' });
    scheduleRender({ active: true });
  }, [cancelRemoteDrawStrokes, sendToMobile, scheduleRender]);

  const exitAltMode = useCallback(() => {
    if (!altHeldRef.current && !remoteDragRef.current) return;
    altHeldRef.current = false;
    setAltHeld(false);
    const activeDrag = remoteDragRef.current;
    if (activeDrag) {
      const dragStrokeId = activeDrag.strokeId;
      commitRemoteDrag(dragStrokeId);
      remotePrevNormRef.current.delete(dragStrokeId);
      remoteMoveMetaRef.current.delete(dragStrokeId);
    }
    sendToMobile(
      'desktop.cursor',
      modHeldRef.current ? { mode: 'move', action: 'move' } : { mode: 'draw' },
    );
    scheduleRender({ active: true });
  }, [commitRemoteDrag, sendToMobile, scheduleRender]);

  // Prevent browser page zoom (trackpad pinch) & horizontal back-swipe navigation on /draw
  useEffect(() => {
    if (route !== '/draw') return;
    const prevHtmlOverscroll = document.documentElement.style.overscrollBehavior;
    const prevBodyOverscroll = document.body.style.overscrollBehavior;
    document.documentElement.style.overscrollBehavior = 'none';
    document.body.style.overscrollBehavior = 'none';

    const preventBrowserZoom = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
      }
    };
    const preventGesture = (e: Event) => {
      e.preventDefault();
    };
    window.addEventListener('wheel', preventBrowserZoom, { passive: false });
    window.addEventListener('gesturestart', preventGesture, { passive: false });
    window.addEventListener('gesturechange', preventGesture, { passive: false });
    window.addEventListener('gestureend', preventGesture, { passive: false });

    return () => {
      document.documentElement.style.overscrollBehavior = prevHtmlOverscroll;
      document.body.style.overscrollBehavior = prevBodyOverscroll;
      window.removeEventListener('wheel', preventBrowserZoom);
      window.removeEventListener('gesturestart', preventGesture);
      window.removeEventListener('gesturechange', preventGesture);
      window.removeEventListener('gestureend', preventGesture);
    };
  }, [route]);

  // ── Keyboard shortcuts ───────────────────────────────────────────────────
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowPalette((v) => !v);
        return;
      }
      if (editingElIdRef.current) return;
      if (modalOpenRef.current) return;

      if (e.key === '?' || e.key === 'F1') {
        e.preventDefault();
        setShowHelp(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        setShowSettings(true);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && selectedIdRef.current) {
        e.preventDefault();
        duplicateSelected();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIdRef.current) {
        e.preventDefault();
        deleteSelected();
        return;
      }
      if (e.key === 'Enter' && selectedIdRef.current) {
        const el = elementsRef.current.find((x) => x.id === selectedIdRef.current);
        if (el && (isShapeElement(el) || isConnectorElement(el))) {
          e.preventDefault();
          setEditingElId(el.id);
          setLabelInput(el.label ?? '');
          return;
        }
      }
      if (selectedIdRef.current && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === ']') {
          e.preventDefault();
          reorderSelected('forward');
          return;
        }
        if (e.key === '[') {
          e.preventDefault();
          reorderSelected('backward');
          return;
        }
        const step = e.shiftKey ? 16 : 4;
        if (e.key === 'ArrowLeft')  { e.preventDefault(); nudgeSelected(-step, 0); return; }
        if (e.key === 'ArrowRight') { e.preventDefault(); nudgeSelected(step, 0); return; }
        if (e.key === 'ArrowUp')    { e.preventDefault(); nudgeSelected(0, -step); return; }
        if (e.key === 'ArrowDown')  { e.preventDefault(); nudgeSelected(0, step); return; }
      }
      if (e.key === 'Shift') {
        shiftHeldRef.current = true;
        if (activeLocalDraftRef.current || activeRemoteDraftRef.current.size > 0 || selectDragRef.current || remoteDragRef.current) {
          scheduleRender({ active: true });
        }
      }
      if (e.key === 'Alt' || e.key === 'AltGraph') {
        e.preventDefault();
        enterAltMode();
      } else if (altHeldRef.current && !e.altKey) {
        exitAltMode();
      }
      if ((e.key === 'Control' || e.key === 'Meta') && !modHeldRef.current) {
        enterMoveMode();
      }
      if (e.code === 'Space' && !spaceHeldRef.current) {
        spaceHeldRef.current = true;
        setSpaceHeld(true);
      }

      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const k = e.key.toLowerCase();
        const toolMap: Record<string, ToolType> = {
          v: 'select',
          p: 'pen',
          h: 'highlighter',
          e: 'eraser',
          r: 'rect',
          o: 'ellipse',
          d: 'diamond',
          t: 'triangle',
          l: 'line',
          a: 'arrow',
        };
        if (toolMap[k]) {
          setTool(toolMap[k]);
          setShowShapesMenu(false);
          if (toolMap[k] !== 'select') selectElement(null);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') {
        shiftHeldRef.current = false;
        if (activeLocalDraftRef.current || activeRemoteDraftRef.current.size > 0 || selectDragRef.current || remoteDragRef.current) {
          scheduleRender({ active: true });
        }
      }
      if (e.key === 'Alt' || e.key === 'AltGraph') {
        e.preventDefault();
        exitAltMode();
      }
      if (e.key === 'Control' || e.key === 'Meta') exitMoveMode();
      if (e.code === 'Space') {
        spaceHeldRef.current = false;
        setSpaceHeld(false);
      }
    };
    const onBlur = () => {
      shiftHeldRef.current = false;
      exitAltMode();
      exitMoveMode();
      spaceHeldRef.current = false;
      setSpaceHeld(false);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        onBlur();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup',   onKeyUp);
    window.addEventListener('blur',    onBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup',   onKeyUp);
      window.removeEventListener('blur',    onBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [
    undo, redo, deleteSelected, duplicateSelected, reorderSelected, nudgeSelected,
    selectElement, enterMoveMode, exitMoveMode, enterAltMode, exitAltMode, scheduleRender,
  ]);

  // ── Sync tool/color to phone ──────────────────────────────────────────────
  useEffect(() => {
    if (!phoneConnected) return;
    sendToMobile('desktop.state', {
      tool,
      color,
      width,
      smoothness: settings.phoneSmoothness,
    });
  }, [tool, color, width, phoneConnected, sendToMobile, settings.phoneSmoothness]);

  // ── First-run tutorial ───────────────────────────────────────────────────
  useEffect(() => {
    if (showLanding) return;
    if (suppressTutorialRef.current) {
      suppressTutorialRef.current = false;
      return;
    }
    if (!settings.showTutorialOnStart) return;
    if (hasSeenTutorial()) return;
    const timer = window.setTimeout(() => setShowTutorial(true), 700);
    return () => window.clearTimeout(timer);
  }, [showLanding, settings.showTutorialOnStart]);

  // Helper to commit a finished shape or connector draft
  const commitDraftElement = useCallback((draft: ActiveDraft) => {
    if (draft.kind === 'shape') {
      const r = normalizeRect(draft.start, draft.current, shiftHeldRef.current);
      if (r.w < 6 && r.h < 6) return;
      const shape: ShapeElement = {
        id: `sh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        kind: 'shape',
        shape: draft.shape,
        x: r.x,
        y: r.y,
        w: r.w,
        h: r.h,
        color: draft.color,
        strokeWidth: draft.strokeWidth,
        strokeStyle: draft.strokeStyle,
        ...(draft.shape === 'rect' ? { cornerRadius: draft.cornerRadius ?? cornerRadiusRef.current } : {}),
        fill: draft.fill,
        bounds: computeShapeBounds(r),
        createdAt: Date.now(),
      };
      elementsRef.current.push(shape);
      historyRef.current.push({ type: 'add', element: shape });
      syncHistoryFlags();
      pendingAppendElsRef.current.push(shape);
      scheduleSave();
      return;
    }

    const connDraft = buildDraftConnector(draft);
    if (Math.hypot(connDraft.end.x - connDraft.start.x, connDraft.end.y - connDraft.start.y) < 4) {
      return;
    }
    const conn: ConnectorElement = {
      ...connDraft,
      id: `cn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: Date.now(),
    };
    elementsRef.current.push(conn);
    historyRef.current.push({ type: 'add', element: conn });
    syncHistoryFlags();
    pendingAppendElsRef.current.push(conn);
    scheduleSave();
  }, [buildDraftConnector, syncHistoryFlags, scheduleSave]);

  // ── WebSocket message handler ─────────────────────────────────────────────
  const handleWsMessage = useCallback((msg: ScriptaWsMessage) => {
    switch (msg.type) {
      case 'session.pending':
        setPendingDevice(msg.payload);
        break;

      case 'session.devices':
        setConnectedDevices(msg.payload.devices || []);
        break;

      case 'peer.connected':
        if (msg.payload.role === 'mobile') {
          setPendingDevice(null);
          if (msg.payload.aspectRatio) phoneAspectRef.current = msg.payload.aspectRatio;
          phoneConnectedRef.current = true;
          setPhoneConnected(true);
          setShowQrModal(false);
          const center = screenToWorld(
            vpWidthRef.current / 2, vpHeightRef.current / 2, cameraRef.current
          );
          cursorTargetWorldRef.current  = { ...center };
          cursorDisplayWorldRef.current = { ...center };
          windowCenterRef.current       = { ...center };
          needsWindowAlignRef.current   = true;
          sendToMobile('desktop.cursor', { mode: modHeldRef.current ? 'move' : 'draw' });
          pushToast({
            message: `${msg.payload.deviceName || 'Phone'} connected — ready to write!`,
            tone: 'success',
          }, 3500);
          scheduleRender({ active: true });
        }
        break;

      case 'peer.disconnected':
        if (msg.payload.role === 'mobile') {
          phoneConnectedRef.current = false;
          setPhoneConnected(false);
          if (remoteDragRef.current) commitRemoteDrag();
          remoteMoveMetaRef.current.clear();
          activeRemoteRef.current.clear();
          activeRemoteDraftRef.current.clear();
          remotePrevNormRef.current.clear();
          remoteSmoothNormRef.current.clear();
          remoteLastRawPointRef.current.clear();
          remoteStartRawPointRef.current.clear();
          alignmentGuidesRef.current = [];
          sizeBadgeRef.current = null;
          snapPreviewRef.current = null;
          scheduleRender({ active: true });
        }
        break;

      case 'pad.resize':
        cancelRemoteDrawStrokes(false);
        phoneAspectRef.current = msg.payload.aspectRatio;
        needsWindowAlignRef.current = true;
        scheduleRender({ active: true });
        break;

      case 'stroke.start': {
        const { strokeId, deviceId, tool: rawTool, color: c, width: bw, point } = msg.payload;

        if (modHeldRef.current || altHeldRef.current || toolRef.current === 'select') {
          remotePrevNormRef.current.set(strokeId, { x: point.x, y: point.y });
          remoteMoveMetaRef.current.set(strokeId, {
            startNorm: { x: point.x, y: point.y },
            maxDistSq: 0,
            startedAt: Date.now(),
          });

          // Pure Ctrl/Cmd Move mode always slides cursor without dragging/resizing
          if (!modHeldRef.current && selectedIdRef.current) {
            const cam = cameraRef.current;
            const byId = buildElementMap();
            const sel = byId.get(selectedIdRef.current);
            const curWp = cursorTargetWorldRef.current;

            if (sel && isShapeElement(sel)) {
              const hitHandle = hitShapeHandle(sel, curWp, cam.zoom, 18);
              if (hitHandle === 'rotate') {
                const center = getShapeCenter(sel);
                remoteDragRef.current = {
                  kind: 'rotate',
                  strokeId,
                  elementId: sel.id,
                  origShape: sel,
                  snapshots: collectElementSnapshots(elementsRef.current, sel),
                  origRotation: sel.rotation ?? 0,
                  startAngle: Math.atan2(curWp.y - center.y, curWp.x - center.x),
                };
                sendToMobile('desktop.cursor', { mode: 'move', action: 'resize' });
                break;
              }
              if (hitHandle) {
                remoteDragRef.current = {
                  kind: 'resize',
                  strokeId,
                  elementId: sel.id,
                  handle: hitHandle,
                  origShape: sel,
                  snapshots: collectElementSnapshots(elementsRef.current, sel),
                  dx: 0,
                  dy: 0,
                };
                sendToMobile('desktop.cursor', { mode: 'move', action: 'resize' });
                break;
              }
            }

            if (sel && isConnectorElement(sel)) {
              const { start, end } = resolveConnectorEndpoints(sel, byId);
              const endHitR = 18 / Math.max(0.1, cam.zoom);
              if (Math.hypot(curWp.x - start.x, curWp.y - start.y) <= endHitR) {
                remoteDragRef.current = {
                  kind: 'endpoint',
                  strokeId,
                  elementId: sel.id,
                  which: 'start',
                  origConn: sel,
                  curPt: { ...start },
                };
                sendToMobile('desktop.cursor', { mode: 'move', action: 'resize' });
                break;
              }
              if (Math.hypot(curWp.x - end.x, curWp.y - end.y) <= endHitR) {
                remoteDragRef.current = {
                  kind: 'endpoint',
                  strokeId,
                  elementId: sel.id,
                  which: 'end',
                  origConn: sel,
                  curPt: { ...end },
                };
                sendToMobile('desktop.cursor', { mode: 'move', action: 'resize' });
                break;
              }
            }

            if (altHeldRef.current && sel) {
              remoteDragRef.current = {
                kind: 'move',
                strokeId,
                elementId: sel.id,
                orig: sel,
                snapshots: collectElementSnapshots(elementsRef.current, sel),
                dx: 0,
                dy: 0,
              };
              sendToMobile('desktop.cursor', { mode: 'move', action: 'drag' });
            }
          }
          break;
        }

        const activeTool = toolRef.current || rawTool;

        if (needsWindowAlignRef.current) {
          windowCenterRef.current = alignWritingWindowCenter(
            { x: point.x, y: point.y },
            cursorTargetWorldRef.current,
            phoneAspectRef.current,
            cameraRef.current,
            vpWidthRef.current,
            vpHeightRef.current,
            settingsRef.current.writingWindowRatio,
          );
          needsWindowAlignRef.current = false;
        }

        const win = getWritingWindow();
        const wp  = windowNormToWorld(point.x, point.y, win);
        cursorTargetWorldRef.current = wp;
        remotePrevNormRef.current.set(drawKey(strokeId), { x: point.x, y: point.y });
        remoteSmoothNormRef.current.set(strokeId, createOneEuroState({ x: point.x, y: point.y }, point.dt));
        remoteLastRawPointRef.current.set(strokeId, point);
        remoteStartRawPointRef.current.set(strokeId, { x: point.x, y: point.y });

        if (activeTool === 'eraser') {
          const buf: ErasedEntry[] = [];
          erasingRemoteRef.current.set(strokeId, buf);
          eraseAtPoint(wp, buf);
          const panned = autoPanToWorldPoint(wp);
          scheduleRender({ static: panned, active: true });
          break;
        }

        if (isShapeTool(activeTool)) {
          activeRemoteDraftRef.current.set(strokeId, {
            kind: 'shape',
            shape: activeTool,
            start: wp,
            current: wp,
            color: c,
            strokeWidth: Math.max(2, bw * 0.6),
            strokeStyle: strokeStyleRef.current,
            cornerRadius: activeTool === 'rect' ? cornerRadiusRef.current : undefined,
            fill: shapeFillRef.current,
          });
          scheduleRender({ active: true });
          break;
        }

        if (isConnectorTool(activeTool)) {
          const snap = findSnapAnchor(wp, elementsRef.current, 18 / cameraRef.current.zoom);
          snapPreviewRef.current = snap ? { shape: snap.shape, activeAnchor: snap.binding } : null;
          activeRemoteDraftRef.current.set(strokeId, {
            kind: 'connector',
            variant: activeTool,
            routing: connRoutingRef.current,
            start: snap ? snap.pt : wp,
            end: snap ? snap.pt : wp,
            startBinding: snap ? snap.binding : null,
            endBinding: null,
            color: c,
            strokeWidth: Math.max(2, bw * 0.6),
            strokeStyle: strokeStyleRef.current,
          });
          scheduleRender({ active: true });
          break;
        }

        const pt: StrokePoint = { x: wp.x, y: wp.y, p: point.p, dt: 0 };
        activeRemoteRef.current.set(strokeId, {
          id: strokeId,
          kind: 'stroke',
          tool: activeTool,
          color: c,
          baseWidth: bw,
          points: [pt],
          bounds: computeBounds([pt]),
          createdAt: msg.ts,
          deviceId,
        });
        const panned = autoPanToWorldPoint(wp);
        scheduleRender({ static: panned, active: true });
        break;
      }

      case 'stroke.points': {
        const { strokeId, points } = msg.payload;
        if (points.length === 0) break;

        if (remotePrevNormRef.current.has(strokeId)) {
          const prevNorm = remotePrevNormRef.current.get(strokeId)!;
          const newest   = points[points.length - 1];
          const meta     = remoteMoveMetaRef.current.get(strokeId);
          if (meta) {
            for (const p of points) {
              const dSq = (p.x - meta.startNorm.x) ** 2 + (p.y - meta.startNorm.y) ** 2;
              if (dSq > meta.maxDistSq) meta.maxDistSq = dSq;
            }
          }
          const { dx, dy } = normDeltaToWorld(
            newest.x - prevNorm.x,
            newest.y - prevNorm.y,
            phoneAspectRef.current,
            cameraRef.current,
            vpWidthRef.current,
          );
          const rDrag = remoteDragRef.current;
          if (rDrag && rDrag.strokeId === strokeId) {
            if (rDrag.kind === 'move') {
              rDrag.dx += dx;
              rDrag.dy += dy;
              const idx = elementsRef.current.findIndex((el) => el.id === rDrag.elementId);
              if (idx !== -1) {
                let moved = translateElement(rDrag.orig, rDrag.dx, rDrag.dy);
                if (isShapeElement(moved) && settingsRef.current.snapToGuides && !modHeldRef.current) {
                  const snap = computeSnapGuides(
                    moved.bounds,
                    elementsRef.current,
                    moved.id,
                    6 / Math.max(0.1, cameraRef.current.zoom),
                  );
                  if (snap.dx !== 0 || snap.dy !== 0) {
                    moved = translateElement(moved, snap.dx, snap.dy);
                  }
                  alignmentGuidesRef.current = snap.guides;
                } else {
                  alignmentGuidesRef.current = [];
                }
                if (isConnectorElement(moved)) {
                  moved = { ...moved, startBinding: null, endBinding: null };
                }
                elementsRef.current[idx] = moved;
                syncBoundConnectors(elementsRef.current);
                scheduleRender({ static: true, active: true });
              }
            } else if (rDrag.kind === 'resize') {
              rDrag.dx += dx;
              rDrag.dy += dy;
              const idx = elementsRef.current.findIndex((el) => el.id === rDrag.elementId);
              if (idx !== -1) {
                const nextShape = resizeShapeByDelta(
                  rDrag.origShape,
                  rDrag.handle,
                  rDrag.dx,
                  rDrag.dy,
                  { keepAspect: shiftHeldRef.current },
                );
                elementsRef.current[idx] = nextShape;
                syncBoundConnectors(elementsRef.current);
                const handlePt = getShapeHandles(nextShape, cameraRef.current.zoom)
                  .find((h) => h.handle === rDrag.handle)?.pt;
                if (handlePt) {
                  cursorTargetWorldRef.current = { ...handlePt };
                  cursorDisplayWorldRef.current = { ...handlePt };
                }
                sizeBadgeRef.current = {
                  x: nextShape.x + nextShape.w / 2,
                  y: nextShape.bounds.maxY,
                  text: `${Math.round(nextShape.w)} × ${Math.round(nextShape.h)}`,
                };
                scheduleRender({ static: true, active: true });
              }
            } else if (rDrag.kind === 'rotate') {
              moveCursorBy(dx, dy);
              const idx = elementsRef.current.findIndex((el) => el.id === rDrag.elementId);
              if (idx !== -1) {
                const center = getShapeCenter(rDrag.origShape);
                const curWp = cursorTargetWorldRef.current;
                let rot = rDrag.origRotation + (Math.atan2(curWp.y - center.y, curWp.x - center.x) - rDrag.startAngle);
                if (shiftHeldRef.current) {
                  const step = Math.PI / 12;
                  rot = Math.round(rot / step) * step;
                }
                const nextShape: ShapeElement = {
                  ...rDrag.origShape,
                  rotation: rot,
                  bounds: computeShapeBounds({ ...rDrag.origShape, rotation: rot }),
                };
                elementsRef.current[idx] = nextShape;
                syncBoundConnectors(elementsRef.current);
                const deg = Math.round(((rot * 180) / Math.PI) % 360);
                sizeBadgeRef.current = {
                  x: center.x,
                  y: nextShape.bounds.maxY,
                  text: `${deg}°`,
                };
                scheduleRender({ static: true, active: true });
              }
            } else if (rDrag.kind === 'endpoint') {
              rDrag.curPt = { x: rDrag.curPt.x + dx, y: rDrag.curPt.y + dy };
              cursorTargetWorldRef.current = { ...rDrag.curPt };
              const idx = elementsRef.current.findIndex((el) => el.id === rDrag.elementId);
              if (idx !== -1) {
                const snap = findSnapAnchor(rDrag.curPt, elementsRef.current, 18 / Math.max(0.1, cameraRef.current.zoom));
                snapPreviewRef.current = snap ? { shape: snap.shape, activeAnchor: snap.binding } : null;
                const cur = elementsRef.current[idx];
                if (isConnectorElement(cur)) {
                  const nextConn: ConnectorElement = rDrag.which === 'start'
                    ? {
                        ...cur,
                        start: snap ? snap.pt : rDrag.curPt,
                        startBinding: snap ? snap.binding : null,
                      }
                    : {
                        ...cur,
                        end: snap ? snap.pt : snapLineEnd(cur.start, rDrag.curPt, shiftHeldRef.current),
                        endBinding: snap ? snap.binding : null,
                      };
                  nextConn.bounds = computeConnectorBounds(nextConn);
                  elementsRef.current[idx] = nextConn;
                  syncBoundConnectors(elementsRef.current);
                  scheduleRender({ static: true, active: true });
                }
              }
            }
          } else {
            moveCursorBy(dx, dy);
            const changed = updateHoverTarget(cursorTargetWorldRef.current, 18);
            if (changed) scheduleRender({ active: true });
          }
          remotePrevNormRef.current.set(strokeId, { x: newest.x, y: newest.y });
          break;
        }

        if (!remotePrevNormRef.current.has(drawKey(strokeId))) break;

        const eraseBuf = erasingRemoteRef.current.get(strokeId);
        if (eraseBuf) {
          const win = getWritingWindow();
          let filterState = remoteSmoothNormRef.current.get(strokeId);
          let lastWp: Point2D | null = null;
          for (const raw of points) {
            if (!filterState) {
              filterState = createOneEuroState({ x: raw.x, y: raw.y }, raw.dt);
              remoteSmoothNormRef.current.set(strokeId, filterState);
            }
            const smoothed = filterOneEuroPoint(
              filterState,
              { x: raw.x, y: raw.y },
              raw.dt,
              settingsRef.current.phoneSmoothness,
              1,
            );
            remoteLastRawPointRef.current.set(strokeId, raw);
            const wp = windowNormToWorld(smoothed.x, smoothed.y, win);
            eraseAtPoint(wp, eraseBuf);
            lastWp = wp;
          }
          const newest = points[points.length - 1];
          remotePrevNormRef.current.set(drawKey(strokeId), { x: newest.x, y: newest.y });
          if (lastWp) {
            cursorTargetWorldRef.current = lastWp;
            const panned = autoPanToWorldPoint(lastWp);
            scheduleRender({ static: panned, active: true });
          }
          break;
        }

        const draft = activeRemoteDraftRef.current.get(strokeId);
        if (draft) {
          const win = getWritingWindow();
          const newest = points[points.length - 1];
          let filterState = remoteSmoothNormRef.current.get(strokeId);
          if (!filterState) {
            filterState = createOneEuroState({ x: newest.x, y: newest.y }, newest.dt);
            remoteSmoothNormRef.current.set(strokeId, filterState);
          }
          const smoothed = filterOneEuroPoint(
            filterState,
            { x: newest.x, y: newest.y },
            newest.dt,
            settingsRef.current.phoneSmoothness,
            1,
          );
          remoteLastRawPointRef.current.set(strokeId, newest);
          const wp = windowNormToWorld(smoothed.x, smoothed.y, win);
          remotePrevNormRef.current.set(drawKey(strokeId), { x: newest.x, y: newest.y });
          cursorTargetWorldRef.current = wp;
          if (draft.kind === 'shape') {
            draft.current = wp;
            const r = normalizeRect(draft.start, wp, shiftHeldRef.current);
            sizeBadgeRef.current = {
              x: r.x + r.w / 2,
              y: r.y + r.h,
              text: `${Math.round(r.w)} × ${Math.round(r.h)}`,
            };
          } else {
            const snap = findSnapAnchor(wp, elementsRef.current, 18 / cameraRef.current.zoom);
            snapPreviewRef.current = snap ? { shape: snap.shape, activeAnchor: snap.binding } : null;
            draft.end = snap ? snap.pt : snapLineEnd(draft.start, wp, shiftHeldRef.current);
            draft.endBinding = snap ? snap.binding : null;
            sizeBadgeRef.current = shiftHeldRef.current && !snap
              ? {
                  x: (draft.start.x + draft.end.x) / 2,
                  y: Math.max(draft.start.y, draft.end.y),
                  text: `${Math.round((Math.atan2(draft.end.y - draft.start.y, draft.end.x - draft.start.x) * 180) / Math.PI)}°`,
                }
              : null;
          }
          scheduleRender({ active: true });
          break;
        }

        const s = activeRemoteRef.current.get(strokeId);
        if (!s) break;
        const win = getWritingWindow();
        let filterState = remoteSmoothNormRef.current.get(strokeId);
        let lastWp: Point2D | null = null;
        for (const raw of points) {
          if (!filterState) {
            filterState = createOneEuroState({ x: raw.x, y: raw.y }, raw.dt);
            remoteSmoothNormRef.current.set(strokeId, filterState);
          }
          const smoothed = filterOneEuroPoint(
            filterState,
            { x: raw.x, y: raw.y },
            raw.dt,
            settingsRef.current.phoneSmoothness,
            1,
          );
          remoteLastRawPointRef.current.set(strokeId, raw);
          const wp = windowNormToWorld(smoothed.x, smoothed.y, win);
          const pt: StrokePoint = { x: wp.x, y: wp.y, p: raw.p, dt: raw.dt };
          s.points.push(pt);
          s.bounds = appendPointToBounds(s.bounds, pt);
          lastWp = wp;
        }
        const newest = points[points.length - 1];
        remotePrevNormRef.current.set(drawKey(strokeId), { x: newest.x, y: newest.y });
        if (lastWp) {
          cursorTargetWorldRef.current = lastWp;
          const panned = autoPanToWorldPoint(lastWp);
          scheduleRender({ static: panned, active: true });
        } else {
          scheduleRender({ active: true });
        }
        break;
      }

      case 'stroke.end': {
        const { strokeId } = msg.payload;
        const moveMeta = remoteMoveMetaRef.current.get(strokeId);
        remoteMoveMetaRef.current.delete(strokeId);
        const wasMoveGesture = remotePrevNormRef.current.has(strokeId);
        remotePrevNormRef.current.delete(strokeId);
        remotePrevNormRef.current.delete(drawKey(strokeId));
        const lastRaw = remoteLastRawPointRef.current.get(strokeId);
        const filterState = remoteSmoothNormRef.current.get(strokeId);
        remoteSmoothNormRef.current.delete(strokeId);
        remoteLastRawPointRef.current.delete(strokeId);
        remoteStartRawPointRef.current.delete(strokeId);

        if (wasMoveGesture) {
          const rDrag = remoteDragRef.current;
          if (rDrag && rDrag.strokeId === strokeId) {
            commitRemoteDrag(strokeId);
            sendToMobile(
              'desktop.cursor',
              modHeldRef.current
                ? { mode: 'move', action: 'move' }
                : altHeldRef.current
                  ? { mode: 'move', action: 'drag' }
                  : { mode: 'draw' },
            );
            break;
          }
          if (moveMeta && moveMeta.maxDistSq < 0.0004 && Date.now() - moveMeta.startedAt < 320) {
            const cam = cameraRef.current;
            const wp  = cursorTargetWorldRef.current;
            const sx  = (wp.x - cam.x) * cam.zoom;
            const sy  = (wp.y - cam.y) * cam.zoom;
            const hitDom = document.elementFromPoint(sx, sy);
            if (
              hitDom &&
              hitDom !== activeCanvasRef.current &&
              hitDom !== staticCanvasRef.current &&
              hitDom !== cursorCanvasRef.current
            ) {
              const clickable = hitDom.closest('button, [role="button"], a, input, select') as HTMLElement | null;
              if (clickable) {
                clickable.click();
                if (clickable.tagName === 'INPUT') clickable.focus();
                break;
              }
            }
            if (modHeldRef.current || toolRef.current === 'select') {
              const byId = buildElementMap();
              const hitR = 8 / cam.zoom;
              let hitEl: BoardElement | null = null;
              for (let i = elementsRef.current.length - 1; i >= 0; i--) {
                if (hitTestElement(elementsRef.current[i], wp, hitR, byId)) {
                  hitEl = elementsRef.current[i];
                  break;
                }
              }
              selectElement(hitEl ? hitEl.id : null);
              scheduleRender({ active: true });
            }
          }
          break;
        }

        const eraseBuf = erasingRemoteRef.current.get(strokeId);
        if (eraseBuf) {
          erasingRemoteRef.current.delete(strokeId);
          if (lastRaw) {
            const win = getWritingWindow();
            const wp = windowNormToWorld(lastRaw.x, lastRaw.y, win);
            eraseAtPoint(wp, eraseBuf);
          }
          if (eraseBuf.length > 0) {
            historyRef.current.push({ type: 'erase', removed: eraseBuf });
            syncHistoryFlags();
            scheduleSave();
          }
          break;
        }

        const draft = activeRemoteDraftRef.current.get(strokeId);
        if (draft) {
          activeRemoteDraftRef.current.delete(strokeId);
          snapPreviewRef.current = null;
          sizeBadgeRef.current = null;
          if (lastRaw) {
            const win = getWritingWindow();
            const endNorm = filterState
              ? filterOneEuroPoint(
                  filterState,
                  { x: lastRaw.x, y: lastRaw.y },
                  lastRaw.dt,
                  settingsRef.current.phoneSmoothness,
                  1,
                )
              : { x: lastRaw.x, y: lastRaw.y };
            const wp = windowNormToWorld(endNorm.x, endNorm.y, win);
            if (draft.kind === 'shape') {
              draft.current = wp;
            } else {
              const snap = findSnapAnchor(wp, elementsRef.current, 18 / cameraRef.current.zoom);
              snapPreviewRef.current = snap ? { shape: snap.shape, activeAnchor: snap.binding } : null;
              draft.end = snap ? snap.pt : snapLineEnd(draft.start, wp, shiftHeldRef.current);
              draft.endBinding = snap ? snap.binding : null;
            }
          }
          commitDraftElement(draft);
          scheduleRender({ active: true });
          break;
        }

        const s = activeRemoteRef.current.get(strokeId);
        if (!s) break;

        if (lastRaw) {
          const win = getWritingWindow();
          const endNorm = filterState
            ? filterOneEuroPoint(
                filterState,
                { x: lastRaw.x, y: lastRaw.y },
                lastRaw.dt,
                settingsRef.current.phoneSmoothness,
                1,
              )
            : { x: lastRaw.x, y: lastRaw.y };
          const wp = windowNormToWorld(endNorm.x, endNorm.y, win);
          const last = s.points[s.points.length - 1];
          if (!last || Math.hypot(wp.x - last.x, wp.y - last.y) > 0.01) {
            const pt: StrokePoint = { x: wp.x, y: wp.y, p: lastRaw.p, dt: lastRaw.dt };
            s.points.push(pt);
          }
        }

        s.points = beautifyStrokePoints(s.points, {
          smoothness: settingsRef.current.phoneSmoothness,
          baseWidth: s.baseWidth / Math.max(0.2, cameraRef.current.zoom),
        });
        s.bounds = computeBounds(s.points);

        if (s.points.length >= 1) {
          elementsRef.current.push(s);
          historyRef.current.push({ type: 'add', element: s });
          syncHistoryFlags();
          getCachedStrokePath(s);
          pendingAppendElsRef.current.push(s);
          scheduleSave();
        }
        activeRemoteRef.current.delete(strokeId);
        scheduleRender({ active: true });
        break;
      }

      case 'stroke.cancel': {
        const { strokeId } = msg.payload;
        remoteMoveMetaRef.current.delete(strokeId);
        remotePrevNormRef.current.delete(strokeId);
        remotePrevNormRef.current.delete(drawKey(strokeId));
        remoteSmoothNormRef.current.delete(strokeId);
        remoteLastRawPointRef.current.delete(strokeId);
        remoteStartRawPointRef.current.delete(strokeId);
        if (remoteDragRef.current?.strokeId === strokeId) {
          revertRemoteDrag(strokeId);
          sendToMobile(
            'desktop.cursor',
            modHeldRef.current
              ? { mode: 'move', action: 'move' }
              : altHeldRef.current
                ? { mode: 'move', action: 'drag' }
                : { mode: 'draw' },
          );
        }
        const erased = erasingRemoteRef.current.get(strokeId);
        if (erased && erased.length > 0) {
          for (let i = erased.length - 1; i >= 0; i--) {
            const { index, element } = erased[i];
            elementsRef.current.splice(Math.min(index, elementsRef.current.length), 0, element);
          }
          scheduleRender({ static: true, active: true });
        }
        erasingRemoteRef.current.delete(strokeId);
        activeRemoteDraftRef.current.delete(strokeId);
        activeRemoteRef.current.delete(strokeId);
        sizeBadgeRef.current = null;
        alignmentGuidesRef.current = [];
        snapPreviewRef.current = null;
        scheduleRender({ active: true });
        break;
      }

      case 'mobile.style': {
        if (msg.payload.color) setColor(msg.payload.color);
        if (typeof msg.payload.width === 'number') setWidth(msg.payload.width);
        if (msg.payload.tool) {
          setTool(msg.payload.tool);
          if (msg.payload.tool !== 'select') selectElement(null);
        }
        break;
      }

      case 'command.trigger':
        switch (msg.payload.action) {
          case 'undo':            undo();        break;
          case 'clear':           clearBoard();  break;
          case 'enter_move':      enterMoveMode(); break;
          case 'exit_move':       exitMoveMode(); break;
          case 'recenter_cursor': {
            const center = screenToWorld(
              vpWidthRef.current / 2, vpHeightRef.current / 2, cameraRef.current
            );
            cursorTargetWorldRef.current = { ...center };
            windowCenterRef.current      = { ...center };
            needsWindowAlignRef.current  = true;
            scheduleRender({ active: true });
            break;
          }
        }
        break;
    }
  }, [
    undo, clearBoard, moveCursorBy, cancelRemoteDrawStrokes,
    enterMoveMode, exitMoveMode, commitRemoteDrag, revertRemoteDrag, updateHoverTarget,
    getWritingWindow, getCachedStrokePath,
    autoPanToWorldPoint, eraseAtPoint, commitDraftElement, syncHistoryFlags,
    scheduleSave, sendToMobile, scheduleRender, buildElementMap, selectElement, pushToast,
  ]);

  // ── Pairing ──────────────────────────────────────────────────────────────
  const startPairing = useCallback(async () => {
    setPairError(null);
    setShowQrModal(true);

    try {
      const [pairRes, netRes] = await Promise.all([
        fetch('/api/pair/create', { method: 'POST' }),
        fetch('/api/network-info'),
      ]);
      if (!pairRes.ok) throw new Error('Failed to create pairing session');

      const pairData = await pairRes.json();
      const netData  = netRes.ok ? await netRes.json() : { lanIp: window.location.hostname };
      const mobileOrigin =
        import.meta.env.VITE_MOBILE_ORIGIN ||
        (import.meta.env.PROD
          ? `${window.location.origin}/m`
          : `${window.location.protocol}//${netData.lanIp}:5174`);
      const mobileUrl = `${mobileOrigin}/?code=${pairData.pairCode}&qr=${encodeURIComponent(pairData.qrSecret || '')}`;
      const qrDataUrl = await QRCode.toDataURL(mobileUrl, {
        width: 240, margin: 2,
        color: { dark: '#0f172a', light: '#f8fafc' },
      });

      setPairing({ sessionId: pairData.sessionId, pairCode: pairData.pairCode,
                   hostToken: pairData.hostToken, qrDataUrl, mobileUrl });

      if (wsRef.current) wsRef.current.close();
      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(
        `${wsProto}//${window.location.host}/ws?sessionId=${pairData.sessionId}&role=desktop&token=${pairData.hostToken}`
      );
      wsRef.current = ws;
      ws.onmessage = (event) => handleWsMessage(JSON.parse(event.data) as ScriptaWsMessage);
      ws.onclose   = () => {
        phoneConnectedRef.current = false;
        setPhoneConnected(false);
        scheduleRender({ active: true });
      };
    } catch (err) {
      setPairError(err instanceof Error ? err.message : 'Pairing failed');
    }
  }, [handleWsMessage, scheduleRender]);

  // ── Landing / tutorial / help dialogs ────────────────────────────────────
  const dismissLanding = useCallback((action: 'start' | 'tour' | 'connect' | 'skip') => {
    try {
      window.localStorage.setItem(LANDING_KEY, 'seen');
    } catch {
      // Ignore storage errors
    }
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('welcome')) {
        url.searchParams.delete('welcome');
        window.history.replaceState({}, '', url.toString());
      }
    } catch {
      // Ignore URL/history errors
    }

    if (action === 'tour') {
      suppressTutorialRef.current = true;
      setShowLanding(false);
      navigateTo('/draw');
      setShowTutorial(true);
      return;
    }
    if (action === 'connect') {
      suppressTutorialRef.current = true;
      setShowLanding(false);
      navigateTo('/draw');
      void startPairing();
      return;
    }
    if (action === 'skip') {
      setShowLanding(false);
      navigateTo('/notes');
      return;
    }
    setShowLanding(false);
    navigateTo('/draw');
  }, [startPairing, navigateTo]);

  const kickDevice = useCallback(async (deviceId: string) => {
    if (!pairing?.sessionId) return;
    try {
      await fetch(`/api/sessions/${pairing.sessionId}/devices/${encodeURIComponent(deviceId)}/kick`, {
        method: 'POST',
      });
    } catch { /* ignore */ }
  }, [pairing?.sessionId]);

  const respondApproval = useCallback(async (allow: boolean) => {
    if (!pairing?.sessionId || !pendingDevice) return;
    const devId = pendingDevice.deviceId;
    setPendingDevice(null);
    try {
      await fetch(`/api/sessions/${pairing.sessionId}/devices/${encodeURIComponent(devId)}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allow }),
      });
    } catch { /* ignore */ }
  }, [pairing?.sessionId, pendingDevice]);

  const handleTutorialClose = useCallback(() => {
    setShowTutorial(false);
    try {
      window.localStorage.setItem(TUTORIAL_KEY, 'seen');
    } catch {
      // Ignore storage errors
    }
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('tour')) {
        url.searchParams.delete('tour');
        window.history.replaceState({}, '', url.toString());
      }
    } catch {
      // Ignore URL/history errors
    }
  }, []);

  const openTutorial = useCallback(() => {
    setShowHelp(false);
    setShowSettings(false);
    setShowLanding(false);
    setShowTutorial(true);
  }, []);

  const openSettings = useCallback((tab?: 'appearance' | 'input' | 'account' | 'data') => {
    setShowHelp(false);
    setShowTutorial(false);
    setShowLanding(false);
    if (typeof tab === 'string') setSettingsTab(tab);
    else setSettingsTab('appearance');
    setShowSettings(true);
  }, []);

  const handleAuthSuccess = useCallback((res: AuthResponse) => {
    setAuthUser(res.user);
    setAuthModalMode(null);
    setSettings((prev) => {
      const merged = mergeServerSettings(res.settings, prev);
      saveSettings(merged);
      return merged;
    });
    pushToast({ message: `Signed in as ${res.user.name || res.user.email}`, tone: 'success' }, 3000);
    if (route === '/') {
      try {
        window.localStorage.setItem(LANDING_KEY, 'seen');
      } catch { /* ignore */ }
      navigateTo('/notes');
    }
  }, [route, navigateTo, pushToast]);

  const handleSignOut = useCallback(() => {
    flushSave(false);
    if (settingsSyncTimerRef.current !== null) {
      window.clearTimeout(settingsSyncTimerRef.current);
      settingsSyncTimerRef.current = null;
    }
    void logoutApi().catch(() => { /* ignore */ });
    setAuthUser(null);
    setAuthModalMode(null);
    setWorkspaceStats(null);
    setShowSettings(false);
    setShowMoreMenu(false);
    setShowPalette(false);
    loadedPageIdRef.current = null;
    elementsDirtyRef.current = false;
    metaDirtyRef.current = false;
    elementsRef.current = [];
    historyRef.current = new CommandHistory();
    syncHistoryFlags();
    selectElement(null);
    setActivePageId(null);
    activePageIdRef.current = null;
    setActivePageTitle('Untitled');
    setPageTitleDraft('Untitled');
    bgTypeRef.current = settingsRef.current.defaultBgType;
    setBgType(bgTypeRef.current);
    scheduleRender({ static: true, active: true });
    navigateTo('/');
    pushToast({ message: 'Signed out', tone: 'info' }, 2600);
  }, [flushSave, syncHistoryFlags, selectElement, scheduleRender, navigateTo, pushToast]);

  const openHelp = useCallback(() => {
    setShowHelp(true);
  }, []);

  const openWelcome = useCallback(() => {
    setShowHelp(false);
    setShowSettings(false);
    setShowTutorial(false);
    setShowLanding(true);
  }, []);

  const openConnect = useCallback(() => {
    setShowHelp(false);
    setShowSettings(false);
    setShowTutorial(false);
    setShowLanding(false);
    void startPairing();
  }, [startPairing]);

  // ── Escape closes the top-most dialog ────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showTutorial) return; // TutorialModal handles its own Escape
      if (showPalette) { setShowPalette(false); return; }
      if (showMoreMenu) { setShowMoreMenu(false); return; }
      if (showDevicesMenu) { setShowDevicesMenu(false); return; }
      if (authModalMode) { setAuthModalMode(null); return; }
      if (showSettings) { setShowSettings(false); return; }
      if (showHelp) { setShowHelp(false); return; }
      if (showQrModal) { setShowQrModal(false); return; }
      if (showLanding) { dismissLanding('skip'); return; }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showTutorial, showPalette, showMoreMenu, showDevicesMenu, authModalMode, showSettings, showHelp, showQrModal, showLanding, dismissLanding]);

  // ── Wheel (pan + zoom) ───────────────────────────────────────────────────
  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const cam = cameraRef.current;
    if (e.ctrlKey || e.metaKey) {
      const factor   = e.deltaY < 0 ? 1.08 : 0.92;
      const nextZoom = Math.min(4, Math.max(0.2, cam.zoom * factor));
      const wb       = screenToWorld(e.clientX, e.clientY, cam);
      cam.zoom       = nextZoom;
      cam.x          = wb.x - e.clientX / nextZoom;
      cam.y          = wb.y - e.clientY / nextZoom;
      const nextPct  = Math.round(nextZoom * 100);
      if (nextPct !== lastZoomPctRef.current) {
        lastZoomPctRef.current = nextPct;
        setZoomPct(nextPct);
      }
    } else {
      cam.x += e.deltaX / cam.zoom;
      cam.y += e.deltaY / cam.zoom;
      clampCursorIntoViewportOnPan();
    }
    scheduleRender({ static: true, active: true });
    scheduleSave('meta');
  };

  // ── Selection handle hit-testing (legacy wrapper kept clean) ────────────
  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const wp = screenToWorld(e.clientX, e.clientY, cameraRef.current);
    const byId = buildElementMap();
    const hitR = 8 / cameraRef.current.zoom;
    for (let i = elementsRef.current.length - 1; i >= 0; i--) {
      const el = elementsRef.current[i];
      if ((isShapeElement(el) || isConnectorElement(el)) && hitTestElement(el, wp, hitR, byId)) {
        selectElement(el.id);
        setEditingElId(el.id);
        setLabelInput(el.label ?? '');
        return;
      }
    }
  };

  // ── Local pointer (mouse / trackpad / local stylus) ──────────────────────
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (altHeldRef.current && !e.altKey) {
      exitAltMode();
    }
    if (showShapesMenu) setShowShapesMenu(false);
    if (editingElIdRef.current) {
      commitElementLabel(editingElIdRef.current, labelInput);
    }

    if (spaceHeldRef.current || e.button === 1) {
      e.currentTarget.setPointerCapture(e.pointerId);
      panningRef.current = {
        startX: e.clientX, startY: e.clientY,
        camX: cameraRef.current.x, camY: cameraRef.current.y,
      };
      return;
    }
    const wp = screenToWorld(e.clientX, e.clientY, cameraRef.current);
    if (modHeldRef.current && phoneConnectedRef.current) {
      windowCenterRef.current       = { ...wp };
      cursorTargetWorldRef.current  = { ...wp };
      cursorDisplayWorldRef.current = { ...wp };
      needsWindowAlignRef.current   = true;
      scheduleRender({ active: true });
      return;
    }

    if (localPointerIdRef.current !== null) return;
    localPointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);

    const cam = cameraRef.current;
    const t = toolRef.current;

    if (t === 'select') {
      const byId = buildElementMap();
      const sel = selectedIdRef.current ? byId.get(selectedIdRef.current) : undefined;

      // 1. Check 8 resize handles, rotation knob, and endpoint handles on currently selected element
      if (sel && isShapeElement(sel)) {
        const hitHandle = hitShapeHandle(sel, wp, cam.zoom, 12);
        if (hitHandle === 'rotate') {
          const center = getShapeCenter(sel);
          selectDragRef.current = {
            mode: 'rotate',
            elementId: sel.id,
            origShape: sel,
            startAngle: Math.atan2(wp.y - center.y, wp.x - center.x),
            origRotation: sel.rotation ?? 0,
            snapshots: collectElementSnapshots(elementsRef.current, sel),
          };
          return;
        }
        if (hitHandle) {
          selectDragRef.current = {
            mode: 'resize',
            elementId: sel.id,
            handle: hitHandle,
            origShape: sel,
            startWorld: wp,
            snapshots: collectElementSnapshots(elementsRef.current, sel),
          };
          return;
        }
      }
      if (sel && isConnectorElement(sel)) {
        const { start, end } = resolveConnectorEndpoints(sel, byId);
        const endHitR = 11 / cam.zoom;
        if (Math.hypot(wp.x - start.x, wp.y - start.y) <= endHitR) {
          selectDragRef.current = { mode: 'endpoint', elementId: sel.id, which: 'start', origConn: sel };
          return;
        }
        if (Math.hypot(wp.x - end.x, wp.y - end.y) <= endHitR) {
          selectDragRef.current = { mode: 'endpoint', elementId: sel.id, which: 'end', origConn: sel };
          return;
        }
      }

      // 2. Hit test top-most element to select & begin move drag
      const hitR = 8 / cam.zoom;
      let hitEl: BoardElement | null = null;
      for (let i = elementsRef.current.length - 1; i >= 0; i--) {
        if (hitTestElement(elementsRef.current[i], wp, hitR, byId)) {
          hitEl = elementsRef.current[i];
          break;
        }
      }

      if (!hitEl) {
        selectElement(null);
        localPointerIdRef.current = null;
        return;
      }

      selectElement(hitEl.id);
      if (isConnectorElement(hitEl)) {
        setConnRouting(hitEl.routing);
        setStrokeStyle(hitEl.strokeStyle ?? 'solid');
      }
      if (isShapeElement(hitEl)) {
        setShapeFill(hitEl.fill);
        setStrokeStyle(hitEl.strokeStyle ?? 'solid');
        if (hitEl.shape === 'rect') setCornerRadius(hitEl.cornerRadius ?? 10);
      }

      selectDragRef.current = {
        mode: 'move',
        elementId: hitEl.id,
        startWorld: wp,
        snapshots: collectElementSnapshots(elementsRef.current, hitEl),
      };
      return;
    }

    cursorTargetWorldRef.current  = { ...wp };
    cursorDisplayWorldRef.current = { ...wp };
    windowCenterRef.current       = { ...wp };
    needsWindowAlignRef.current   = true;

    if (t === 'eraser') {
      const buf: ErasedEntry[] = [];
      erasingLocalRef.current = buf;
      eraseAtPoint(wp, buf);
      scheduleRender({ active: true });
      return;
    }

    if (isShapeTool(t)) {
      activeLocalDraftRef.current = {
        kind: 'shape',
        shape: t,
        start: wp,
        current: wp,
        color: colorRef.current,
        strokeWidth: Math.max(2, widthRef.current * 0.6),
        strokeStyle: strokeStyleRef.current,
        cornerRadius: t === 'rect' ? cornerRadiusRef.current : undefined,
        fill: shapeFillRef.current,
      };
      scheduleRender({ active: true });
      return;
    }

    if (isConnectorTool(t)) {
      const snap = findSnapAnchor(wp, elementsRef.current, 18 / cam.zoom);
      snapPreviewRef.current = snap ? { shape: snap.shape, activeAnchor: snap.binding } : null;
      activeLocalDraftRef.current = {
        kind: 'connector',
        variant: t,
        routing: connRoutingRef.current,
        start: snap ? snap.pt : wp,
        end: snap ? snap.pt : wp,
        startBinding: snap ? snap.binding : null,
        endBinding: null,
        color: colorRef.current,
        strokeWidth: Math.max(2, widthRef.current * 0.6),
        strokeStyle: strokeStyleRef.current,
      };
      scheduleRender({ active: true });
      return;
    }

    const pt: StrokePoint = { x: wp.x, y: wp.y, p: e.pressure || 0.5, dt: 0 };
    activeLocalRef.current = {
      id: `d_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      kind: 'stroke',
      tool: t,
      color: colorRef.current,
      baseWidth: widthRef.current,
      points: [pt],
      bounds: computeBounds([pt]),
      createdAt: Date.now(),
    };
    scheduleRender({ active: true });
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (panningRef.current) {
      const dx = (e.clientX - panningRef.current.startX) / cameraRef.current.zoom;
      const dy = (e.clientY - panningRef.current.startY) / cameraRef.current.zoom;
      cameraRef.current.x = panningRef.current.camX - dx;
      cameraRef.current.y = panningRef.current.camY - dy;
      clampCursorIntoViewportOnPan();
      scheduleRender({ static: true, active: true });
      return;
    }

    const wp  = screenToWorld(e.clientX, e.clientY, cameraRef.current);
    const cam = cameraRef.current;

    // Hovering (no local drag)
    if (localPointerIdRef.current === null) {
      const prevMouse = lastMouseClientRef.current;
      const movedEnough = !prevMouse ||
        (e.clientX - prevMouse.x) ** 2 + (e.clientY - prevMouse.y) ** 2 >= 16;
      lastMouseClientRef.current = { x: e.clientX, y: e.clientY };

      cursorTargetWorldRef.current  = { ...wp };
      cursorDisplayWorldRef.current = { ...wp };
      windowCenterRef.current       = { ...wp };
      if (movedEnough) needsWindowAlignRef.current = true;

      // Show magnetic ports when hovering with Line or Arrow tool
      if (isConnectorTool(toolRef.current)) {
        const snap = findSnapAnchor(wp, elementsRef.current, 18 / cam.zoom);
        const nextPreview = snap ? { shape: snap.shape, activeAnchor: snap.binding } : null;
        if (Boolean(snapPreviewRef.current) !== Boolean(nextPreview) ||
            snapPreviewRef.current?.shape.id !== nextPreview?.shape.id ||
            snapPreviewRef.current?.activeAnchor?.anchor !== nextPreview?.activeAnchor?.anchor) {
          snapPreviewRef.current = nextPreview;
          scheduleRender({ active: true });
          return;
        }
      } else if (snapPreviewRef.current) {
        snapPreviewRef.current = null;
        scheduleRender({ active: true });
        return;
      }

      const hoverChanged = updateHoverTarget(wp, phoneConnectedRef.current ? 18 : 12);
      if (hoverChanged || phoneConnectedRef.current) {
        scheduleRender({ active: true });
      }
      return;
    }

    if (e.pointerId !== localPointerIdRef.current) return;

    // ── Active Select drag (move / resize / rotate / endpoint rebind) ─────
    const drag = selectDragRef.current;
    if (drag) {
      if (drag.mode === 'move') {
        const dx = wp.x - drag.startWorld.x;
        const dy = wp.y - drag.startWorld.y;
        const orig = drag.snapshots.get(drag.elementId);
        if (orig) {
          const idx = elementsRef.current.findIndex((el) => el.id === drag.elementId);
          if (idx !== -1) {
            let moved = translateElement(orig, dx, dy);
            if (isShapeElement(moved) && settingsRef.current.snapToGuides && !modHeldRef.current) {
              const snap = computeSnapGuides(
                moved.bounds,
                elementsRef.current,
                moved.id,
                6 / Math.max(0.1, cam.zoom),
              );
              if (snap.dx !== 0 || snap.dy !== 0) {
                moved = translateElement(moved, snap.dx, snap.dy);
              }
              alignmentGuidesRef.current = snap.guides;
            } else {
              alignmentGuidesRef.current = [];
            }
            if (isConnectorElement(moved)) {
              moved = { ...moved, startBinding: null, endBinding: null };
            }
            elementsRef.current[idx] = moved;
            syncBoundConnectors(elementsRef.current);
            scheduleRender({ static: true, active: true });
          }
        }
      } else if (drag.mode === 'resize') {
        const dx = wp.x - drag.startWorld.x;
        const dy = wp.y - drag.startWorld.y;
        const idx = elementsRef.current.findIndex((el) => el.id === drag.elementId);
        if (idx !== -1) {
          const nextShape = resizeShapeByDelta(
            drag.origShape,
            drag.handle,
            dx,
            dy,
            { keepAspect: e.shiftKey, fromCenter: e.altKey },
          );
          elementsRef.current[idx] = nextShape;
          syncBoundConnectors(elementsRef.current);
          sizeBadgeRef.current = {
            x: nextShape.x + nextShape.w / 2,
            y: nextShape.bounds.maxY,
            text: `${Math.round(nextShape.w)} × ${Math.round(nextShape.h)}`,
          };
          scheduleRender({ static: true, active: true });
        }
      } else if (drag.mode === 'rotate') {
        const idx = elementsRef.current.findIndex((el) => el.id === drag.elementId);
        if (idx !== -1) {
          const center = getShapeCenter(drag.origShape);
          let rot = drag.origRotation + (Math.atan2(wp.y - center.y, wp.x - center.x) - drag.startAngle);
          if (e.shiftKey) {
            const step = Math.PI / 12;
            rot = Math.round(rot / step) * step;
          }
          const nextShape: ShapeElement = {
            ...drag.origShape,
            rotation: rot,
            bounds: computeShapeBounds({ ...drag.origShape, rotation: rot }),
          };
          elementsRef.current[idx] = nextShape;
          syncBoundConnectors(elementsRef.current);
          const deg = Math.round(((rot * 180) / Math.PI) % 360);
          sizeBadgeRef.current = {
            x: center.x,
            y: nextShape.bounds.maxY,
            text: `${deg}°`,
          };
          scheduleRender({ static: true, active: true });
        }
      } else if (drag.mode === 'endpoint') {
        const idx = elementsRef.current.findIndex((el) => el.id === drag.elementId);
        if (idx !== -1) {
          const snap = findSnapAnchor(wp, elementsRef.current, 18 / cam.zoom);
          snapPreviewRef.current = snap ? { shape: snap.shape, activeAnchor: snap.binding } : null;
          const cur = elementsRef.current[idx];
          if (isConnectorElement(cur)) {
            const nextConn: ConnectorElement = drag.which === 'start'
              ? {
                  ...cur,
                  start: snap ? snap.pt : wp,
                  startBinding: snap ? snap.binding : null,
                }
              : {
                  ...cur,
                  end: snap ? snap.pt : snapLineEnd(cur.start, wp, shiftHeldRef.current),
                  endBinding: snap ? snap.binding : null,
                };
            nextConn.bounds = computeConnectorBounds(nextConn);
            elementsRef.current[idx] = nextConn;
            syncBoundConnectors(elementsRef.current);
            scheduleRender({ static: true, active: true });
          }
        }
      }
      return;
    }

    if (erasingLocalRef.current) {
      eraseAtPoint(wp, erasingLocalRef.current);
      cursorTargetWorldRef.current  = { ...wp };
      cursorDisplayWorldRef.current = { ...wp };
      windowCenterRef.current       = { ...wp };
      needsWindowAlignRef.current   = true;
      scheduleRender({ active: true });
      return;
    }

    if (activeLocalDraftRef.current) {
      const d = activeLocalDraftRef.current;
      if (d.kind === 'shape') {
        d.current = wp;
        const r = normalizeRect(d.start, wp, e.shiftKey);
        sizeBadgeRef.current = {
          x: r.x + r.w / 2,
          y: r.y + r.h,
          text: `${Math.round(r.w)} × ${Math.round(r.h)}`,
        };
      } else {
        const snap = findSnapAnchor(wp, elementsRef.current, 18 / cam.zoom);
        snapPreviewRef.current = snap ? { shape: snap.shape, activeAnchor: snap.binding } : null;
        d.end = snap ? snap.pt : snapLineEnd(d.start, wp, e.shiftKey);
        d.endBinding = snap ? snap.binding : null;
        sizeBadgeRef.current = e.shiftKey && !snap
          ? {
              x: (d.start.x + d.end.x) / 2,
              y: Math.max(d.start.y, d.end.y),
              text: `${Math.round((Math.atan2(d.end.y - d.start.y, d.end.x - d.start.x) * 180) / Math.PI)}°`,
            }
          : null;
      }
      scheduleRender({ active: true });
      return;
    }

    if (!activeLocalRef.current) return;
    const pts  = activeLocalRef.current.points;
    const prev = pts[pts.length - 1];
    if ((wp.x - prev.x) ** 2 + (wp.y - prev.y) ** 2 < 2) return;
    const pt: StrokePoint = {
      x: wp.x,
      y: wp.y,
      p: e.pressure || 0.5,
      dt: Date.now() - activeLocalRef.current.createdAt,
    };
    pts.push(pt);
    activeLocalRef.current.bounds = appendPointToBounds(activeLocalRef.current.bounds, pt);
    cursorTargetWorldRef.current  = { ...wp };
    cursorDisplayWorldRef.current = { ...wp };
    windowCenterRef.current       = { ...wp };
    needsWindowAlignRef.current   = true;
    scheduleRender({ active: true });
  };

  const finishLocalStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (panningRef.current) {
      panningRef.current = null;
      clampCursorIntoViewportOnPan();
      scheduleRender({ active: true });
      scheduleSave('meta');
      return;
    }
    if (e.pointerId !== localPointerIdRef.current) return;
    localPointerIdRef.current = null;

    const drag = selectDragRef.current;
    if (drag) {
      selectDragRef.current = null;
      snapPreviewRef.current = null;
      alignmentGuidesRef.current = [];
      sizeBadgeRef.current = null;
      const patches: ElementPatch[] = [];
      if (drag.mode === 'endpoint') {
        const after = elementsRef.current.find((el) => el.id === drag.elementId);
        if (after && after !== drag.origConn) {
          patches.push({ before: drag.origConn, after });
        }
      } else {
        for (const [id, before] of drag.snapshots.entries()) {
          const after = elementsRef.current.find((el) => el.id === id);
          if (after && after !== before) {
            patches.push({ before, after });
          }
        }
      }
      if (patches.length > 0) {
        historyRef.current.push({ type: 'patch', patches });
        syncHistoryFlags();
        scheduleSave();
      }
      scheduleRender({ static: true, active: true });
      return;
    }

    if (erasingLocalRef.current) {
      const removed = erasingLocalRef.current;
      erasingLocalRef.current = null;
      if (removed.length > 0) {
        historyRef.current.push({ type: 'erase', removed });
        syncHistoryFlags();
        scheduleSave();
      }
      return;
    }

    if (activeLocalDraftRef.current) {
      const draft = activeLocalDraftRef.current;
      activeLocalDraftRef.current = null;
      snapPreviewRef.current = null;
      sizeBadgeRef.current = null;
      commitDraftElement(draft);
      scheduleRender({ active: true });
      return;
    }

    if (activeLocalRef.current) {
      const finalized = activeLocalRef.current;
      finalized.points = beautifyStrokePoints(finalized.points, {
        smoothness: settingsRef.current.phoneSmoothness,
        baseWidth: finalized.baseWidth / Math.max(0.2, cameraRef.current.zoom),
      });
      finalized.bounds = computeBounds(finalized.points);
      elementsRef.current.push(finalized);
      historyRef.current.push({ type: 'add', element: finalized });
      syncHistoryFlags();
      getCachedStrokePath(finalized);
      pendingAppendElsRef.current.push(finalized);
      activeLocalRef.current = null;
      scheduleRender({ active: true });
      scheduleSave();
    }
  };

  // Compute contextual toolbar visibility & inline label overlay position
  void uiTick;
  const selectedEl = selectedId
    ? elementsRef.current.find((e) => e.id === selectedId) ?? null
    : null;
  const showConnectorOptions = isConnectorTool(tool) || (selectedEl !== null && isConnectorElement(selectedEl));
  const showShapeOptions = isShapeTool(tool) || (selectedEl !== null && isShapeElement(selectedEl));
  const activeShapeFills = settings.paperTheme === 'light' ? LIGHT_SHAPE_FILLS : SHAPE_FILLS;
  const isExtraShapeActive =
    tool === 'triangle' || tool === 'parallelogram' || tool === 'pill' || tool === 'hexagon' || tool === 'cylinder';

  const editingEl = editingElId
    ? elementsRef.current.find((e) => e.id === editingElId && (isShapeElement(e) || isConnectorElement(e))) ?? null
    : null;

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <div style={{ position: 'relative', width: '100vw', height: '100vh', overflow: 'hidden' }}>
      <canvas
        ref={staticCanvasRef}
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      />
      <canvas
        ref={activeCanvasRef}
        onWheel={onWheel}
        onDoubleClick={onDoubleClick}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishLocalStroke}
        onPointerCancel={finishLocalStroke}
        style={{
          position: 'absolute', inset: 0, touchAction: 'none',
          cursor: spaceHeld
            ? 'grab'
            : phoneConnected
              ? 'none'
              : tool === 'select'
                ? (hoverCursor ?? 'default')
                : 'crosshair',
        }}
      />
      <canvas
        ref={cursorCanvasRef}
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 55 }}
      />

      {/* ── Inline Shape / Connector Multi-line Label Editor ── */}
      {editingEl && (isShapeElement(editingEl) || isConnectorElement(editingEl)) && (() => {
        const cam = cameraRef.current;
        const worldPt = isShapeElement(editingEl)
          ? { x: editingEl.x + editingEl.w / 2, y: editingEl.y + editingEl.h / 2 }
          : getConnectorMidpoint(editingEl, buildElementMap());
        const cx = (worldPt.x - cam.x) * cam.zoom;
        const cy = (worldPt.y - cam.y) * cam.zoom;
        const boxW = isShapeElement(editingEl)
          ? Math.max(140, Math.min(300, editingEl.w * cam.zoom - 12))
          : 160;
        const lineCount = Math.max(1, labelInput.split('\n').length);
        const boxH = Math.min(140, Math.max(36, 20 + lineCount * 20));
        return (
          <textarea
            autoFocus
            value={labelInput}
            placeholder="Label… (Shift+Enter newline)"
            rows={lineCount}
            onChange={(e) => setLabelInput(e.target.value)}
            onBlur={() => commitElementLabel(editingEl.id, labelInput)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                commitElementLabel(editingEl.id, labelInput);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setEditingElId(null);
              }
            }}
            style={{
              position: 'fixed',
              left: cx - boxW / 2,
              top: cy - boxH / 2,
              width: boxW,
              height: boxH,
              padding: '6px 8px',
              textAlign: 'center',
              resize: 'none',
              background: 'rgba(15, 23, 42, 0.96)',
              color: '#f8fafc',
              border: '1.5px solid #38bdf8',
              borderRadius: 8,
              fontSize: 13.5,
              lineHeight: 1.35,
              outline: 'none',
              zIndex: 40,
            }}
          />
        );
      })()}

      {/* ── 3-Zone Floating Header Chrome (Phone button NEVER clips!) ── */}
      <div data-scripta-ui="true" className="sc-topbar">
        {/* Top-Left: Notes + Brand + Inline Page Title + Live Save Badge */}
        <div className="sc-topbar-left">
          <div className="sc-island" style={{ gap: 6 }}>
            <button
              onClick={() => navigateTo('/notes')}
              title="Back to Notebooks & Pages"
              className="sc-btn"
              style={{
                height: 30,
                padding: '0 9px',
                borderRadius: 8,
                background: 'rgba(30, 41, 59, 0.9)',
                border: '1px solid rgba(148, 163, 184, 0.2)',
                color: '#e2e8f0',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              ← <span className="sc-hide-sm">Notes</span>
            </button>

            <button
              onClick={openWelcome}
              title="Home / Welcome"
              aria-label="Open welcome page"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '0 2px',
                background: 'transparent',
                border: 'none',
                color: '#f8fafc',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <img
                src={assetUrl('logo.png')}
                alt=""
                width={22}
                height={22}
                style={{ borderRadius: 6, objectFit: 'contain', display: 'block' }}
              />
              <span className="sc-brand-text" style={{ fontSize: 13, fontWeight: 700, letterSpacing: 0.2 }}>
                Scripta
              </span>
            </button>

            <Divider />

            <input
              value={pageTitleDraft}
              onChange={(e) => setPageTitleDraft(e.target.value)}
              onBlur={commitPageTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  setPageTitleDraft(activePageTitle);
                  e.currentTarget.blur();
                }
              }}
              aria-label="Page title"
              title="Click to rename page"
              className="sc-page-title-input"
            />

            <button
              onClick={() => {
                if (saveStatus === 'error' || saveStatus === 'dirty') flushSave(false);
              }}
              title={
                saveStatus === 'saved'
                  ? 'All changes saved to SQLite'
                  : saveStatus === 'saving'
                    ? 'Saving to SQLite...'
                    : saveStatus === 'dirty'
                      ? 'Unsaved changes — click to save now'
                      : 'Offline — draft saved locally; click to retry'
              }
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '3px 7px',
                borderRadius: 999,
                fontSize: 11,
                fontWeight: 600,
                cursor: saveStatus === 'error' || saveStatus === 'dirty' ? 'pointer' : 'default',
                flexShrink: 0,
                border: `1px solid ${
                  saveStatus === 'saved'
                    ? 'rgba(52,211,153,0.28)'
                    : saveStatus === 'error'
                      ? 'rgba(251,191,36,0.48)'
                      : 'rgba(56,189,248,0.35)'
                }`,
                background:
                  saveStatus === 'saved'
                    ? 'rgba(16,185,129,0.1)'
                    : saveStatus === 'error'
                      ? 'rgba(245,158,11,0.14)'
                      : 'rgba(56,189,248,0.12)',
                color:
                  saveStatus === 'saved'
                    ? '#6ee7b7'
                    : saveStatus === 'error'
                      ? '#fde68a'
                      : '#7dd3fc',
              }}
            >
              <span
                className={`sc-live-dot ${saveStatus === 'saving' ? 'sc-pulse' : ''}`}
                style={{
                  width: 6,
                  height: 6,
                  background:
                    saveStatus === 'saved'
                      ? '#34d399'
                      : saveStatus === 'error'
                        ? '#fbbf24'
                        : '#38bdf8',
                }}
              />
              <span className="sc-hide-sm">
                {saveStatus === 'saved'
                  ? 'Saved'
                  : saveStatus === 'saving'
                    ? 'Saving…'
                    : saveStatus === 'dirty'
                      ? 'Sync'
                      : 'Retry'}
              </span>
            </button>
          </div>
        </div>

        {/* Top-Center: Compact Core Tools Only */}
        <div className="sc-topbar-center">
          <div className="sc-island">
            <button onClick={() => setTool('select')} title="Select / Move / Resize (V)" aria-label="Select" className="sc-tool-btn" data-active={tool === 'select'}>
              <SelectSvg />
            </button>
            <button onClick={() => { setTool('pen'); selectElement(null); }} title="Pen (P)" aria-label="Pen" className="sc-tool-btn" data-active={tool === 'pen'}>
              <PenSvg />
            </button>
            <button onClick={() => { setTool('highlighter'); selectElement(null); }} title="Highlighter (H)" aria-label="Highlighter" className="sc-tool-btn" data-active={tool === 'highlighter'}>
              <HighlighterSvg />
            </button>
            <button onClick={() => { setTool('eraser'); selectElement(null); }} title="Eraser (E)" aria-label="Eraser" className="sc-tool-btn" data-active={tool === 'eraser'}>
              <EraserSvg />
            </button>

            <Divider />

            <button onClick={() => { setTool('rect'); selectElement(null); }} title="Rectangle (R · Shift for square)" aria-label="Rectangle" className="sc-tool-btn" data-active={tool === 'rect'}>
              <RectSvg />
            </button>
            <button onClick={() => { setTool('ellipse'); selectElement(null); }} title="Circle / Ellipse (O · Shift for circle)" aria-label="Ellipse" className="sc-tool-btn" data-active={tool === 'ellipse'}>
              <EllipseSvg />
            </button>
            <button onClick={() => { setTool('diamond'); setShowShapesMenu(false); selectElement(null); }} title="Diamond / Decision (D)" aria-label="Diamond" className="sc-tool-btn" data-active={tool === 'diamond'}>
              <DiamondSvg />
            </button>
            <button
              onClick={() => setShowShapesMenu((v) => !v)}
              title="More shapes (Triangle, I/O, Pill, Hexagon, Database)"
              aria-label="More shapes"
              className="sc-tool-btn"
              data-active={showShapesMenu || isExtraShapeActive}
              style={{ width: 24 }}
            >
              <ShapesMoreSvg />
            </button>
            <button onClick={() => { setTool('line'); setShowShapesMenu(false); selectElement(null); }} title="Line (L · Shift snaps angle)" aria-label="Line" className="sc-tool-btn" data-active={tool === 'line'}>
              <LineSvg />
            </button>
            <button onClick={() => { setTool('arrow'); setShowShapesMenu(false); selectElement(null); }} title="Arrow Connector (A · snaps to shape ports)" aria-label="Arrow" className="sc-tool-btn" data-active={tool === 'arrow'}>
              <ArrowSvg />
            </button>

            <Divider />

            <button onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo" className="sc-tool-btn">
              <UndoSvg />
            </button>
            <button onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo" className="sc-tool-btn">
              <RedoSvg />
            </button>
          </div>
        </div>

        {/* Top-Right: Prominent Phone Connect Button + Overflow Menu */}
        <div className="sc-topbar-right">
          <div className="sc-island" style={{ gap: 6 }}>
            <button
              onClick={() => {
                setShowMoreMenu(false);
                if (phoneConnected) setShowDevicesMenu((v) => !v);
                else void startPairing();
              }}
              data-connected={phoneConnected}
              data-moving={phoneConnected && modHeld}
              className="sc-phone-btn"
              title={
                phoneConnected
                  ? (modHeld ? 'Phone connected (Move mode) — click for devices' : 'Phone connected — click for devices')
                  : 'Connect phone as wireless drawing tablet'
              }
              aria-label={phoneConnected ? 'Connected devices' : 'Connect phone'}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <rect width="14" height="20" x="5" y="2" rx="2" ry="2" />
                <path d="M12 18h.01" />
              </svg>
              <span className="sc-phone-label">
                {phoneConnected ? (altHeld ? 'Dragging' : modHeld ? 'Moving' : 'Phone Live') : 'Connect Phone'}
              </span>
              <span
                className={`sc-live-dot ${phoneConnected ? 'sc-pulse' : ''}`}
                style={{
                  background: phoneConnected ? (altHeld ? '#fbbf24' : modHeld ? '#38bdf8' : '#34d399') : '#bae6fd',
                }}
              />
            </button>

            <button
              onClick={() => {
                setShowDevicesMenu(false);
                setShowMoreMenu((v) => !v);
              }}
              title="Board options (Export, Theme, Background, Clear)"
              aria-label="More board options"
              className="sc-tool-btn"
              data-active={showMoreMenu}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="5" cy="12" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="19" cy="12" r="1.8" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* ── Overflow Board Menu (⋯) ── */}
      {showMoreMenu && (
        <div
          data-scripta-ui="true"
          className="sc-pop-in"
          style={{
            position: 'fixed',
            top: 62,
            right: 12,
            width: 224,
            background: 'rgba(15, 23, 42, 0.97)',
            border: '1px solid rgba(148, 163, 184, 0.25)',
            borderRadius: 13,
            padding: 8,
            display: 'flex',
            flexDirection: 'column',
            gap: 3,
            boxShadow: '0 16px 36px rgba(0,0,0,0.52)',
            zIndex: 52,
            color: '#f8fafc',
            backdropFilter: 'blur(14px)',
          }}
        >
          <MenuRow
            icon={<BgSvg bg={bgType} />}
            label={`Pattern: ${bgType.charAt(0).toUpperCase() + bgType.slice(1)}`}
            onClick={() => { cycleBg(); }}
          />
          <MenuRow
            icon={<PaperThemeSvg theme={settings.paperTheme} />}
            label={settings.paperTheme === 'light' ? 'Switch to Dark Mode' : 'Switch to Light Paper'}
            onClick={() => { togglePaperTheme(); }}
          />
          <MenuRow
            icon={<DownloadSvg />}
            label="Export PNG"
            onClick={() => { setShowMoreMenu(false); exportPng(); }}
          />
          <MenuRow
            icon={
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
            }
            label="Backup All (JSON)"
            onClick={() => {
              setShowMoreMenu(false);
              void downloadWorkspaceBackup()
                .then(() => pushToast({ message: 'Backup JSON downloaded', tone: 'success' }))
                .catch(() => pushToast({ message: 'Backup failed', tone: 'danger' }));
            }}
          />
          <div style={{ height: 1, background: 'rgba(148,163,184,0.14)', margin: '4px 2px' }} />
          {authUser ? (
            <>
              <MenuRow
                icon={
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                    <circle cx="12" cy="7" r="4" />
                  </svg>
                }
                label={authUser.name || authUser.email}
                onClick={() => {
                  setShowMoreMenu(false);
                  openSettings('account');
                }}
              />
              <MenuRow
                icon={
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                    <polyline points="16 17 21 12 16 7" />
                    <line x1="21" y1="12" x2="9" y2="12" />
                  </svg>
                }
                label="Sign out"
                onClick={() => {
                  setShowMoreMenu(false);
                  handleSignOut();
                }}
              />
            </>
          ) : (
            <MenuRow
              icon={
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                  <polyline points="10 17 15 12 10 7" />
                  <line x1="15" y1="12" x2="3" y2="12" />
                </svg>
              }
              label="Sign in"
              onClick={() => {
                setShowMoreMenu(false);
                setAuthModalMode('login');
              }}
            />
          )}
          <div style={{ height: 1, background: 'rgba(148,163,184,0.14)', margin: '4px 2px' }} />
          <MenuRow
            icon={<ClearSvg />}
            label="Clear Board (Undoable)"
            danger
            onClick={() => {
              setShowMoreMenu(false);
              clearBoard();
              pushToast({
                message: 'Board cleared',
                tone: 'warning',
                actionLabel: 'Undo',
                onAction: () => undo(),
              }, 6000);
            }}
          />
        </div>
      )}

      {/* ── More Shapes Popover ── */}
      {showShapesMenu && (
        <div data-scripta-ui="true" className="sc-shapes-popover sc-pop-in">
          {(
            [
              { kind: 'rect', icon: <RectSvg />, hint: 'R' },
              { kind: 'ellipse', icon: <EllipseSvg />, hint: 'O' },
              { kind: 'diamond', icon: <DiamondSvg />, hint: 'D' },
              { kind: 'triangle', icon: <TriangleSvg />, hint: 'T' },
              { kind: 'parallelogram', icon: <ParallelogramSvg />, hint: '' },
              { kind: 'pill', icon: <PillSvg />, hint: '' },
              { kind: 'hexagon', icon: <HexagonSvg />, hint: '' },
              { kind: 'cylinder', icon: <CylinderSvg />, hint: '' },
            ] as const
          ).map((item) => (
            <button
              key={item.kind}
              className="sc-shape-tile"
              data-active={tool === item.kind}
              onClick={() => {
                setTool(item.kind);
                setShowShapesMenu(false);
                selectElement(null);
              }}
              title={item.hint ? `${SHAPE_LABELS[item.kind]} (${item.hint})` : SHAPE_LABELS[item.kind]}
            >
              {item.icon}
              <span>{SHAPE_LABELS[item.kind]}</span>
            </button>
          ))}
        </div>
      )}

      {/* ── Floating Style Dock (Colors & Stroke Width — edits selected element live!) ── */}
      <div data-scripta-ui="true" className="sc-style-dock">
        {(settings.paperTheme === 'light'
          ? ['#1e293b', '#0284c7', '#059669', '#d97706', '#e11d48']
          : COLORS
        ).map((c) => (
          <button
            key={c}
            onClick={() => applyColor(c)}
            title={`Color ${c}`}
            aria-label={`Color ${c}`}
            className="sc-btn"
            style={{
              width: 20,
              height: 20,
              borderRadius: '50%',
              background: c,
              padding: 0,
              cursor: 'pointer',
              border: (selectedEl ? selectedEl.color : color) === c
                ? (settings.paperTheme === 'light' ? '2.5px solid #0f172a' : '2.5px solid #fff')
                : '2px solid rgba(255,255,255,0.15)',
              boxShadow: (selectedEl ? selectedEl.color : color) === c ? `0 0 10px ${c}88` : 'none',
            }}
          />
        ))}
        <div style={{ width: 18, height: 1, background: 'rgba(148,163,184,0.2)', flexShrink: 0 }} className="sc-hide-sm" />
        {WIDTHS.map((w, idx) => (
          <button
            key={w}
            onClick={() => applyWidth(w)}
            title={`Stroke width ${w}px`}
            aria-label={`Stroke width ${w}px`}
            className="sc-tool-btn"
            data-active={width === w}
            style={{ width: 28, height: 28 }}
          >
            <span
              style={{
                width: 4 + idx * 3,
                height: 4 + idx * 3,
                borderRadius: '50%',
                background: '#f8fafc',
                display: 'block',
              }}
            />
          </button>
        ))}
      </div>

      {/* ── Off-screen Content Recovery Pill ── */}
      {contentOffscreen && route === '/draw' && (
        <button
          data-scripta-ui="true"
          onClick={zoomToFit}
          className="sc-btn sc-toast-in"
          style={{
            position: 'fixed',
            bottom: 68,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 32,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 14px',
            borderRadius: 999,
            background: 'rgba(2, 132, 199, 0.92)',
            color: '#f0f9ff',
            border: '1px solid rgba(125, 211, 252, 0.7)',
            boxShadow: '0 10px 26px rgba(2, 132, 199, 0.42)',
            fontSize: 12.5,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <span>Your notes are off-screen · Jump to content</span>
        </button>
      )}

      {/* ── Subtle low-opacity canvas status indicator ── */}
      {phoneConnected && (
        <div
          style={{
            position: 'fixed',
            bottom: 16,
            left: 16,
            zIndex: 10,
            pointerEvents: 'none',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '4px 10px',
            borderRadius: 999,
            background: 'rgba(15, 23, 42, 0.45)',
            border: '1px solid rgba(148, 163, 184, 0.14)',
            color: '#cbd5e1',
            fontSize: 11,
            fontWeight: 500,
            opacity: 0.55,
            userSelect: 'none',
          }}
        >
          <span style={{
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: altHeld ? '#fbbf24' : modHeld ? '#38bdf8' : '#34d399',
          }} />
          <span>{altHeld ? 'Dragging' : modHeld ? 'Moving' : 'Phone'}</span>
        </div>
      )}

      {/* ── Connected Devices Popover ── */}
      {showDevicesMenu && (
        <div
          style={{
            position: 'fixed',
            top: 62,
            right: 20,
            width: 240,
            background: 'rgba(15,23,42,0.96)',
            border: '1px solid #334155',
            borderRadius: 12,
            padding: 12,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            boxShadow: '0 12px 32px rgba(0,0,0,0.45)',
            zIndex: 50,
            color: '#f8fafc',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: '#cbd5e1' }}>Connected Devices</span>
            <button
              onClick={() => setShowDevicesMenu(false)}
              style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 14 }}
            >
              ×
            </button>
          </div>
          {connectedDevices.length === 0 ? (
            <span style={{ fontSize: 12, color: '#64748b' }}>No phones connected</span>
          ) : (
            connectedDevices.map((dev) => (
              <div
                key={dev.deviceId}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '6px 8px',
                  borderRadius: 8,
                  background: '#1e293b',
                  fontSize: 12,
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#34d399' }} />
                  {dev.name}
                </span>
                <button
                  onClick={() => kickDevice(dev.deviceId)}
                  style={{
                    background: 'rgba(251,113,133,0.14)',
                    color: '#fda4af',
                    border: '1px solid rgba(251,113,133,0.35)',
                    borderRadius: 6,
                    padding: '2px 7px',
                    fontSize: 11,
                    cursor: 'pointer',
                  }}
                >
                  Disconnect
                </button>
              </div>
            ))
          )}
          <button
            onClick={() => { setShowDevicesMenu(false); void startPairing(); }}
            style={{
              background: '#0284c7',
              color: '#fff',
              border: 'none',
              borderRadius: 8,
              padding: '6px 10px',
              fontSize: 12,
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            Show QR / Pair Code
          </button>
        </div>
      )}

      {/* ── Contextual Properties Sub-bar (Shapes / Connectors / Selection) ── */}
      {(showConnectorOptions || showShapeOptions || selectedEl) && (
        <div
          data-scripta-ui="true"
          className="sc-subbar sc-pop-in"
          style={{
          display: 'flex', alignItems: 'center', gap: 6, padding: '5px 10px',
          background: 'rgba(15,23,42,0.94)', border: '1px solid rgba(148,163,184,0.22)',
          borderRadius: 11, backdropFilter: 'blur(12px)', fontSize: 11, color: '#cbd5e1',
          boxShadow: '0 8px 20px rgba(0,0,0,0.35)',
          userSelect: 'none', whiteSpace: 'nowrap',
        }}>
          {selectedEl && isShapeElement(selectedEl) && (
            <>
              <select
                value={selectedEl.shape}
                onChange={(e) => setSelectedShapeKind(e.target.value as ShapeKind)}
                title="Change shape type"
                style={{
                  background: '#1e293b',
                  color: '#f8fafc',
                  border: '1px solid #334155',
                  borderRadius: 6,
                  padding: '3px 6px',
                  fontSize: 11,
                  cursor: 'pointer',
                  outline: 'none',
                }}
              >
                {(Object.keys(SHAPE_LABELS) as ShapeKind[]).map((k) => (
                  <option key={k} value={k}>{SHAPE_LABELS[k]}</option>
                ))}
              </select>
              <Divider />
            </>
          )}

          {(showShapeOptions || showConnectorOptions) && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                {(['solid', 'dashed', 'dotted'] as const).map((st) => {
                  const curStyle =
                    selectedEl && (isShapeElement(selectedEl) || isConnectorElement(selectedEl))
                      ? (selectedEl.strokeStyle ?? 'solid')
                      : strokeStyle;
                  return (
                    <button
                      key={st}
                      onClick={() => setElementStrokeStyle(st)}
                      title={`Border/Line: ${st}`}
                      aria-label={`Line style ${st}`}
                      style={{ ...pillBtnStyle(curStyle === st), padding: '3px 5px', display: 'inline-flex', alignItems: 'center' }}
                    >
                      <StrokeStyleIcon style={st} />
                    </button>
                  );
                })}
              </div>
              <Divider />
            </>
          )}

          {showShapeOptions && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <span style={{ color: '#94a3b8', marginRight: 1 }}>Fill</span>
              {activeShapeFills.map((f) => {
                const curFill = selectedEl && isShapeElement(selectedEl) ? selectedEl.fill : shapeFill;
                const active = curFill === f.value;
                return (
                  <button
                    key={f.label}
                    onClick={() => setElementShapeFill(f.value)}
                    title={`Background: ${f.label}`}
                    aria-label={`Background: ${f.label}`}
                    style={{
                      width: 16,
                      height: 16,
                      borderRadius: '50%',
                      padding: 0,
                      cursor: 'pointer',
                      background: f.swatch === 'transparent' ? (settings.paperTheme === 'light' ? '#f7f4eb' : '#06090f') : f.swatch,
                      border: active ? '2px solid #fff' : '1px solid #475569',
                      boxSizing: 'border-box',
                    }}
                  />
                );
              })}
              {(tool === 'rect' || (selectedEl && isShapeElement(selectedEl) && selectedEl.shape === 'rect')) && (
                <>
                  <Divider />
                  <button
                    onClick={toggleSelectedCornerRadius}
                    title="Toggle rounded / sharp corners"
                    style={pillBtnStyle(
                      (selectedEl && isShapeElement(selectedEl)
                        ? (selectedEl.cornerRadius ?? 10)
                        : cornerRadius) > 0
                    )}
                  >
                    {(selectedEl && isShapeElement(selectedEl)
                      ? (selectedEl.cornerRadius ?? 10)
                      : cornerRadius) > 0 ? 'Rounded' : 'Sharp'}
                  </button>
                </>
              )}
            </div>
          )}

          {showConnectorOptions && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              {selectedEl && isConnectorElement(selectedEl) && (
                <>
                  <button onClick={toggleSelectedConnectorVariant} style={pillBtnStyle(selectedEl.variant === 'arrow')}>
                    {selectedEl.variant === 'arrow' ? 'Arrow' : 'Line'}
                  </button>
                  <button onClick={toggleSelectedConnectorStartArrow} title="Toggle double-headed arrow" style={pillBtnStyle(Boolean(selectedEl.startArrow))}>
                    ⇄ Both
                  </button>
                  <button onClick={flipSelectedConnector} title="Flip arrow direction" style={pillBtnStyle(false)}>
                    Flip
                  </button>
                </>
              )}
              {(['straight', 'orthogonal', 'curved'] as const).map((rt) => {
                const curRouting = selectedEl && isConnectorElement(selectedEl) ? selectedEl.routing : connRouting;
                return (
                  <button key={rt} onClick={() => setSelectedConnectorRouting(rt)} style={pillBtnStyle(curRouting === rt)}>
                    {rt === 'straight' ? 'Straight' : rt === 'orthogonal' ? 'Elbow' : 'Curved'}
                  </button>
                );
              })}
            </div>
          )}

          {selectedEl && (isShapeElement(selectedEl) || isConnectorElement(selectedEl)) && (
            <>
              <Divider />
              <button
                onClick={() => {
                  setEditingElId(selectedEl.id);
                  setLabelInput(selectedEl.label ?? '');
                }}
                style={pillBtnStyle(false)}
              >
                Text
              </button>
            </>
          )}

          {selectedEl && (
            <>
              <Divider />
              <button onClick={duplicateSelected} title="Duplicate (Ctrl+D)" aria-label="Duplicate" style={{ ...pillBtnStyle(false), padding: '3px 6px', display: 'inline-flex', alignItems: 'center' }}>
                <DuplicateSvg />
              </button>
              <button onClick={() => reorderSelected('forward')} title="Bring forward (])" aria-label="Bring forward" style={{ ...pillBtnStyle(false), padding: '3px 5px', display: 'inline-flex', alignItems: 'center' }}>
                <BringForwardSvg />
              </button>
              <button onClick={() => reorderSelected('backward')} title="Send backward ([)" aria-label="Send backward" style={{ ...pillBtnStyle(false), padding: '3px 5px', display: 'inline-flex', alignItems: 'center' }}>
                <SendBackwardSvg />
              </button>
              <button onClick={deleteSelected} style={{ ...pillBtnStyle(false), color: '#fb7185', borderColor: 'rgba(251,113,133,0.4)' }}>
                Delete
              </button>
            </>
          )}
        </div>
      )}

      {/* ── Zoom / Fit / Command Palette / Settings / Help ── */}
      <div
        data-scripta-ui="true"
        className="sc-island"
        style={{
          position: 'fixed',
          bottom: 12,
          right: 12,
          zIndex: 30,
          gap: 4,
          padding: '4px 6px',
        }}
      >
        <button
          onClick={() => setShowPalette(true)}
          title="Quick jump & commands (Ctrl+K)"
          className="sc-btn"
          style={{
            background: 'rgba(30,41,59,0.85)',
            color: '#94a3b8',
            border: '1px solid rgba(148,163,184,0.2)',
            borderRadius: 7,
            padding: '4px 8px',
            fontSize: 11,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          ⌘K
        </button>
        <Divider />
        <button onClick={() => zoomBy(0.85)} title="Zoom out" aria-label="Zoom out" className="sc-tool-btn" style={{ width: 26, height: 26, fontSize: 15 }}>−</button>
        <button
          onClick={resetView}
          title="Reset zoom to 100%"
          className="sc-btn"
          style={{
            background: 'transparent',
            color: '#cbd5e1',
            border: 'none',
            borderRadius: 6,
            padding: '4px 6px',
            fontSize: 11.5,
            fontWeight: 600,
            cursor: 'pointer',
            minWidth: 44,
          }}
        >
          {zoomPct}%
        </button>
        <button onClick={() => zoomBy(1.18)} title="Zoom in" aria-label="Zoom in" className="sc-tool-btn" style={{ width: 26, height: 26, fontSize: 15 }}>+</button>
        <button
          onClick={zoomToFit}
          title="Zoom to fit all elements"
          className="sc-btn"
          style={{
            background: 'rgba(30,41,59,0.85)',
            color: '#cbd5e1',
            border: '1px solid rgba(148,163,184,0.2)',
            borderRadius: 7,
            padding: '4px 8px',
            fontSize: 11.5,
            fontWeight: 500,
            cursor: 'pointer',
          }}
        >
          Fit
        </button>
        <Divider />
        <button
          onClick={() => openSettings('appearance')}
          title="Settings (Ctrl+,)"
          aria-label="Settings"
          className="sc-tool-btn"
          style={{ width: 28, height: 28 }}
        >
          <SettingsSvg />
        </button>
        <button
          onClick={openHelp}
          title="Help & Shortcuts (?)"
          aria-label="Help"
          className="sc-tool-btn"
          style={{ width: 28, height: 28 }}
        >
          <HelpSvg />
        </button>
      </div>

      {/* ── QR Modal ── */}
      {showQrModal && (
        <div onClick={() => setShowQrModal(false)} style={{
          position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.75)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 60,
        }}>
          <div onClick={(e) => e.stopPropagation()} style={{
            background: '#0f172a', border: '1px solid #334155', borderRadius: 16,
            padding: 24, width: 340, textAlign: 'center',
            display: 'flex', flexDirection: 'column', gap: 14, alignItems: 'center',
          }}>
            <img
              src={assetUrl('logo.png')}
              alt="Scripta"
              width={44}
              height={44}
              style={{ borderRadius: 10, objectFit: 'contain' }}
            />
            <h3 style={{ margin: 0, fontSize: 18 }}>Connect Your Phone</h3>
            <p style={{ margin: 0, fontSize: 13, color: '#94a3b8' }}>
              Scan the QR code on the same Wi-Fi. No app install needed.
            </p>
            {pairError && <p style={{ color: '#fb7185', fontSize: 13 }}>{pairError}</p>}
            {pairing && (<>
              <img src={pairing.qrDataUrl} alt="Scripta QR" style={{ borderRadius: 12, width: 220, height: 220 }} />
              <div style={{ fontSize: 13, color: '#94a3b8' }}>
                Code: <strong style={{ color: '#f8fafc', letterSpacing: 2, fontSize: 16 }}>{pairing.pairCode}</strong>
              </div>
              <div style={{ fontSize: 11, color: '#64748b', wordBreak: 'break-all' }}>{pairing.mobileUrl}</div>
            </>)}
            <button onClick={() => setShowQrModal(false)} style={pillBtnStyle(false)}>Close</button>
          </div>
        </div>
      )}

      {/* ── Pending Device Approval Prompt ── */}
      {pendingDevice && (
        <div style={{
          position: 'fixed', top: 68, right: 20, zIndex: 65,
          background: 'rgba(15,23,42,0.98)', border: '1px solid #38bdf8',
          borderRadius: 12, padding: '12px 14px', width: 270,
          boxShadow: '0 12px 32px rgba(0,0,0,0.55)', color: '#f8fafc',
          display: 'flex', flexDirection: 'column', gap: 10,
        }}>
          <div style={{ fontSize: 13, lineHeight: 1.4 }}>
            <strong>{pendingDevice.deviceName}</strong> wants to connect to this board.
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button
              onClick={() => void respondApproval(false)}
              style={{
                background: '#1e293b', color: '#fda4af', border: '1px solid rgba(251,113,133,0.4)',
                borderRadius: 8, padding: '6px 12px', fontSize: 12, cursor: 'pointer',
              }}
            >
              Deny
            </button>
            <button
              onClick={() => void respondApproval(true)}
              style={{
                background: '#0284c7', color: '#fff', border: '1px solid #38bdf8',
                borderRadius: 8, padding: '6px 14px', fontSize: 12, fontWeight: 600, cursor: 'pointer',
              }}
            >
              Allow
            </button>
          </div>
        </div>
      )}

      {/* ── Notes Browser Route (/notes) ── */}
      {route === '/notes' && !showLanding && authUser && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 70, overflowY: 'auto' }}>
          <NotesView
            onOpenPage={(pageId) => navigateTo('/draw', pageId)}
            onOpenLanding={() => navigateTo('/')}
            onConnectPhone={() => {
              if (phoneConnected) setShowDevicesMenu(true);
              else void startPairing();
            }}
            phoneConnected={phoneConnected}
            onOpenPalette={() => setShowPalette(true)}
            onToast={pushToast}
            authUser={authUser}
            onOpenAccount={() => openSettings('account')}
            onSignOut={handleSignOut}
          />
        </div>
      )}

      {/* ── Global Quick Switcher (Ctrl+K) ── */}
      <CommandPalette
        open={showPalette}
        onClose={() => setShowPalette(false)}
        onOpenPage={(pageId) => navigateTo('/draw', pageId)}
        onOpenNotes={() => navigateTo('/notes')}
        onConnectPhone={() => {
          if (phoneConnected) setShowDevicesMenu(true);
          else void startPairing();
        }}
        onToggleTheme={route === '/draw' ? togglePaperTheme : undefined}
        onExportPng={route === '/draw' ? exportPng : undefined}
        onBackup={() => {
          void downloadWorkspaceBackup()
            .then(() => pushToast({ message: 'Backup JSON downloaded', tone: 'success' }))
            .catch(() => pushToast({ message: 'Backup failed', tone: 'danger' }));
        }}
      />

      {/* ── Non-blocking Toast Notifications ── */}
      <ToastHost toasts={toasts} onDismiss={dismissToast} />

      {/* ── Landing / Tutorial / Settings / Help ── */}
      {showLanding && (
        <LandingPage
          onStart={() => dismissLanding('start')}
          onTour={() => dismissLanding('tour')}
          onConnect={() => dismissLanding('connect')}
          onSkip={() => dismissLanding('skip')}
          authUser={authUser}
          onOpenAuth={(mode) => setAuthModalMode(mode)}
        />
      )}

      {showTutorial && <TutorialModal onClose={handleTutorialClose} />}

      {showSettings && (
        <SettingsModal
          settings={settings}
          onChange={updateSettings}
          onReset={resetSettings}
          onClose={() => setShowSettings(false)}
          initialTab={settingsTab}
          authUser={authUser}
          onUserChange={setAuthUser}
          onSignOut={handleSignOut}
          onOpenAuth={(mode) => {
            setShowSettings(false);
            setAuthModalMode(mode);
          }}
          onExportBackup={() => {
            void downloadWorkspaceBackup()
              .then(() => pushToast({ message: 'Backup JSON downloaded', tone: 'success' }))
              .catch(() => pushToast({ message: 'Backup failed', tone: 'danger' }));
          }}
          onOpenHelp={openHelp}
          onStartTour={openTutorial}
          workspaceStats={workspaceStats}
        />
      )}

      {(authModalMode !== null || authRequiredOnRoute) && (
        <AuthModal
          mode={authModalMode ?? 'login'}
          dismissible={!authRequiredOnRoute}
          onSuccess={handleAuthSuccess}
          onClose={() => setAuthModalMode(null)}
        />
      )}

      {showHelp && (
        <HelpModal
          onClose={() => setShowHelp(false)}
          onStartTour={openTutorial}
          onConnect={openConnect}
          onOpenWelcome={openWelcome}
          onOpenSettings={() => openSettings('appearance')}
        />
      )}
    </div>
  );
}

function Divider() {
  return <div style={{ width: 1, height: 20, background: 'rgba(148,163,184,0.2)', flexShrink: 0 }} />;
}

function MenuRow({
  icon,
  label,
  onClick,
  danger = false,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className="sc-btn"
      style={{
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        gap: 9,
        padding: '8px 10px',
        borderRadius: 8,
        border: '1px solid transparent',
        background: 'transparent',
        color: danger ? '#fda4af' : '#e2e8f0',
        fontSize: 12.5,
        fontWeight: 500,
        cursor: 'pointer',
        textAlign: 'left',
      }}
    >
      <span style={{ display: 'inline-flex', width: 16, height: 16, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        {icon}
      </span>
      <span>{label}</span>
    </button>
  );
}

function pillBtnStyle(active: boolean): React.CSSProperties {
  return {
    background: active ? '#0369a1' : '#1e293b',
    color: '#f8fafc',
    border: `1px solid ${active ? '#38bdf8' : '#334155'}`,
    borderRadius: 6,
    padding: '3px 8px',
    fontSize: 11,
    cursor: 'pointer',
  };
}
