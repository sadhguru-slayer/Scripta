import {
  boundsIntersect,
  computeBounds,
  hitTestStroke,
  pointToSegmentDistSq,
  renderSmoothStroke,
} from './geometry';
import type {
  AnchorSide,
  BoardElement,
  Bounds,
  ConnectorElement,
  ElementBinding,
  PaperTheme,
  Point2D,
  Rect,
  ResizeHandle,
  ShapeElement,
  ShapeKind,
  Stroke,
  StrokeStyle,
} from './model';

export const SHAPE_KINDS: readonly ShapeKind[] = [
  'rect',
  'ellipse',
  'diamond',
  'triangle',
  'parallelogram',
  'pill',
  'hexagon',
  'cylinder',
] as const;

export function isShapeKind(value: string): value is ShapeKind {
  return (SHAPE_KINDS as readonly string[]).includes(value);
}

export function isShapeElement(el: BoardElement): el is ShapeElement {
  return el.kind === 'shape';
}

export function isConnectorElement(el: BoardElement): el is ConnectorElement {
  return el.kind === 'connector';
}

export function isStrokeElement(el: BoardElement): el is Stroke {
  return !el.kind || el.kind === 'stroke';
}

// ── Rotation Helpers ─────────────────────────────────────────────────────────

export function getShapeCenter(shape: Pick<ShapeElement, 'x' | 'y' | 'w' | 'h'>): Point2D {
  return { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 };
}

export function rotatePoint(pt: Point2D, center: Point2D, angleRad: number): Point2D {
  if (!angleRad) return pt;
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const dx = pt.x - center.x;
  const dy = pt.y - center.y;
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

export function inverseRotatePoint(pt: Point2D, center: Point2D, angleRad: number): Point2D {
  if (!angleRad) return pt;
  return rotatePoint(pt, center, -angleRad);
}

// ── Shape Normalization & Snapping ───────────────────────────────────────────

/**
 * Normalises drag start/end coordinates into a positive-size rectangle.
 * When `lockSquare` is true (Shift held), constrains width and height to match.
 */
export function normalizeRect(start: Point2D, end: Point2D, lockSquare = false): Rect {
  let dx = end.x - start.x;
  let dy = end.y - start.y;
  if (lockSquare) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    dx = (dx < 0 ? -1 : 1) * side;
    dy = (dy < 0 ? -1 : 1) * side;
  }
  return {
    x: dx < 0 ? start.x + dx : start.x,
    y: dy < 0 ? start.y + dy : start.y,
    w: Math.abs(dx),
    h: Math.abs(dy),
  };
}

/**
 * Snaps `end` around `start` to 15-degree angle increments when `snapAngle` is true.
 */
export function snapLineEnd(start: Point2D, end: Point2D, snapAngle = false): Point2D {
  if (!snapAngle) return end;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return end;
  const step = Math.PI / 12; // 15°
  const angle = Math.round(Math.atan2(dy, dx) / step) * step;
  return {
    x: start.x + Math.cos(angle) * len,
    y: start.y + Math.sin(angle) * len,
  };
}

/**
 * Computes the axis-aligned bounding box of a shape (accounting for rotation).
 */
export function computeShapeBounds(
  shape: Pick<ShapeElement, 'x' | 'y' | 'w' | 'h' | 'rotation'>,
): Bounds {
  const rot = shape.rotation ?? 0;
  if (!rot) {
    return {
      minX: shape.x,
      minY: shape.y,
      maxX: shape.x + shape.w,
      maxY: shape.y + shape.h,
    };
  }
  const c = getShapeCenter(shape);
  const corners = [
    rotatePoint({ x: shape.x, y: shape.y }, c, rot),
    rotatePoint({ x: shape.x + shape.w, y: shape.y }, c, rot),
    rotatePoint({ x: shape.x + shape.w, y: shape.y + shape.h }, c, rot),
    rotatePoint({ x: shape.x, y: shape.y + shape.h }, c, rot),
  ];
  let minX = corners[0].x;
  let minY = corners[0].y;
  let maxX = corners[0].x;
  let maxY = corners[0].y;
  for (let i = 1; i < corners.length; i++) {
    if (corners[i].x < minX) minX = corners[i].x;
    if (corners[i].y < minY) minY = corners[i].y;
    if (corners[i].x > maxX) maxX = corners[i].x;
    if (corners[i].y > maxY) maxY = corners[i].y;
  }
  return { minX, minY, maxX, maxY };
}

// ── 8-Point Transform Handles & Rotation Knob ────────────────────────────────

export interface ShapeHandlePoint {
  handle: ResizeHandle | 'rotate';
  pt: Point2D;
}

/**
 * Returns world-space positions for a shape's 8 resize handles and top rotation knob,
 * rotated smoothly with `shape.rotation`.
 */
export function getShapeHandles(
  shape: Pick<ShapeElement, 'x' | 'y' | 'w' | 'h' | 'rotation'>,
  camZoom: number,
): ShapeHandlePoint[] {
  const safeZoom = Math.max(0.1, camZoom);
  const pad = 6 / safeZoom;
  const rotDist = 24 / safeZoom;
  const c = getShapeCenter(shape);
  const rot = shape.rotation ?? 0;

  const minX = shape.x - pad;
  const minY = shape.y - pad;
  const maxX = shape.x + shape.w + pad;
  const maxY = shape.y + shape.h + pad;
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;

  const local: ShapeHandlePoint[] = [
    { handle: 'nw', pt: { x: minX, y: minY } },
    { handle: 'n',  pt: { x: midX, y: minY } },
    { handle: 'ne', pt: { x: maxX, y: minY } },
    { handle: 'e',  pt: { x: maxX, y: midY } },
    { handle: 'se', pt: { x: maxX, y: maxY } },
    { handle: 's',  pt: { x: midX, y: maxY } },
    { handle: 'sw', pt: { x: minX, y: maxY } },
    { handle: 'w',  pt: { x: minX, y: midY } },
    { handle: 'rotate', pt: { x: midX, y: minY - rotDist } },
  ];

  if (!rot) return local;
  return local.map((h) => ({ handle: h.handle, pt: rotatePoint(h.pt, c, rot) }));
}

export function hitShapeHandle(
  shape: Pick<ShapeElement, 'x' | 'y' | 'w' | 'h' | 'rotation'>,
  wp: Point2D,
  camZoom: number,
  hitRadiusScreenPx = 12,
): ResizeHandle | 'rotate' | null {
  const hitR = hitRadiusScreenPx / Math.max(0.1, camZoom);
  const hitRSq = hitR * hitR;
  const handles = getShapeHandles(shape, camZoom);

  // Check rotation and corners first so they take priority on small shapes
  const priorityOrder: (ResizeHandle | 'rotate')[] = [
    'rotate', 'nw', 'ne', 'sw', 'se', 'n', 'e', 's', 'w',
  ];
  const byHandle = new Map(handles.map((h) => [h.handle, h.pt]));

  let best: ResizeHandle | 'rotate' | null = null;
  let bestDistSq = hitRSq;

  for (const h of priorityOrder) {
    const pt = byHandle.get(h);
    if (!pt) continue;
    const dSq = (wp.x - pt.x) ** 2 + (wp.y - pt.y) ** 2;
    if (dSq <= bestDistSq) {
      bestDistSq = dSq;
      best = h;
    }
  }
  return best;
}

export interface ResizeShapeOptions {
  keepAspect?: boolean;
  fromCenter?: boolean;
  minSize?: number;
}

/**
 * Resizes a shape using a world-space drag delta `(worldDx, worldDy)` relative to `orig`,
 * properly handling rotation, Shift aspect-ratio lock, and Alt center-out resize.
 */
export function resizeShapeByDelta(
  orig: ShapeElement,
  handle: ResizeHandle,
  worldDx: number,
  worldDy: number,
  opts?: ResizeShapeOptions,
): ShapeElement {
  const minSize = opts?.minSize ?? 16;
  const rot = orig.rotation ?? 0;

  // Project delta into shape's local unrotated axes
  const cos = Math.cos(-rot);
  const sin = Math.sin(-rot);
  const dx = worldDx * cos - worldDy * sin;
  const dy = worldDx * sin + worldDy * cos;

  const hasW = handle.includes('w');
  const hasE = handle.includes('e');
  const hasN = handle.includes('n');
  const hasS = handle.includes('s');

  const isCorner = (hasW || hasE) && (hasN || hasS);
  const mult = opts?.fromCenter ? 2 : 1;

  let nw = orig.w;
  let nh = orig.h;

  if (hasW) nw = orig.w - dx * mult;
  else if (hasE) nw = orig.w + dx * mult;

  if (hasN) nh = orig.h - dy * mult;
  else if (hasS) nh = orig.h + dy * mult;

  if (opts?.keepAspect && orig.w > 0 && orig.h > 0) {
    const aspect = orig.w / orig.h;
    if (isCorner) {
      const scaleW = nw / orig.w;
      const scaleH = nh / orig.h;
      const scale = Math.abs(scaleW - 1) >= Math.abs(scaleH - 1) ? scaleW : scaleH;
      nw = orig.w * scale;
      nh = orig.h * scale;
    } else if (hasW || hasE) {
      nh = nw / aspect;
    } else if (hasN || hasS) {
      nw = nh * aspect;
    }
  }

  // Clamp minimum size while respecting aspect ratio if locked
  if (nw < minSize) {
    if (opts?.keepAspect && orig.w > 0 && orig.h > 0) {
      const scale = minSize / orig.w;
      nw = minSize;
      nh = Math.max(minSize, orig.h * scale);
    } else {
      nw = minSize;
    }
  }
  if (nh < minSize) {
    if (opts?.keepAspect && orig.w > 0 && orig.h > 0) {
      const scale = minSize / orig.h;
      nh = minSize;
      nw = Math.max(minSize, orig.w * scale);
    } else {
      nh = minSize;
    }
  }

  // Keep the opposite edge/corner (or center) stationary in rotated world space
  const origCenter = getShapeCenter(orig);
  let anchorLocalX = 0;
  let anchorLocalY = 0;
  if (!opts?.fromCenter) {
    if (hasW) anchorLocalX = orig.w / 2;
    else if (hasE) anchorLocalX = -orig.w / 2;

    if (hasN) anchorLocalY = orig.h / 2;
    else if (hasS) anchorLocalY = -orig.h / 2;
  }

  const newAnchorLocalX = opts?.fromCenter ? 0 : (hasW ? nw / 2 : hasE ? -nw / 2 : 0);
  const newAnchorLocalY = opts?.fromCenter ? 0 : (hasN ? nh / 2 : hasS ? -nh / 2 : 0);

  const shiftLocalX = anchorLocalX - newAnchorLocalX;
  const shiftLocalY = anchorLocalY - newAnchorLocalY;

  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);
  const newCenter: Point2D = {
    x: origCenter.x + shiftLocalX * cosR - shiftLocalY * sinR,
    y: origCenter.y + shiftLocalX * sinR + shiftLocalY * cosR,
  };

  const nx = newCenter.x - nw / 2;
  const ny = newCenter.y - nh / 2;

  return {
    ...orig,
    x: nx,
    y: ny,
    w: nw,
    h: nh,
    bounds: computeShapeBounds({ x: nx, y: ny, w: nw, h: nh, rotation: rot }),
  };
}

// ── Smart Alignment Guides ───────────────────────────────────────────────────

export interface AlignmentGuide {
  axis: 'x' | 'y';
  pos: number;
  from: number;
  to: number;
}

export interface SnapGuideResult {
  dx: number;
  dy: number;
  guides: AlignmentGuide[];
}

/**
 * Computes edge & center alignment snap deltas and visual guide segments
 * between `movingBounds` and all other shape elements within `threshold`.
 */
export function computeSnapGuides(
  movingBounds: Bounds,
  others: BoardElement[],
  excludeId: string,
  threshold: number,
): SnapGuideResult {
  const mXs = [
    movingBounds.minX,
    (movingBounds.minX + movingBounds.maxX) / 2,
    movingBounds.maxX,
  ];
  const mYs = [
    movingBounds.minY,
    (movingBounds.minY + movingBounds.maxY) / 2,
    movingBounds.maxY,
  ];

  let bestDx = threshold + 1;
  let bestDy = threshold + 1;
  let snapXTarget: number | null = null;
  let snapYTarget: number | null = null;
  let snapXBounds: Bounds | null = null;
  let snapYBounds: Bounds | null = null;

  for (const el of others) {
    if (!isShapeElement(el) || el.id === excludeId) continue;
    const b = el.bounds;
    const tXs = [b.minX, (b.minX + b.maxX) / 2, b.maxX];
    const tYs = [b.minY, (b.minY + b.maxY) / 2, b.maxY];

    for (const mx of mXs) {
      for (const tx of tXs) {
        const diff = tx - mx;
        if (Math.abs(diff) <= threshold && Math.abs(diff) < Math.abs(bestDx)) {
          bestDx = diff;
          snapXTarget = tx;
          snapXBounds = b;
        }
      }
    }

    for (const my of mYs) {
      for (const ty of tYs) {
        const diff = ty - my;
        if (Math.abs(diff) <= threshold && Math.abs(diff) < Math.abs(bestDy)) {
          bestDy = diff;
          snapYTarget = ty;
          snapYBounds = b;
        }
      }
    }
  }

  const dx = snapXTarget !== null ? bestDx : 0;
  const dy = snapYTarget !== null ? bestDy : 0;
  const guides: AlignmentGuide[] = [];

  if (snapXTarget !== null && snapXBounds) {
    guides.push({
      axis: 'x',
      pos: snapXTarget,
      from: Math.min(movingBounds.minY + dy, snapXBounds.minY) - 18,
      to: Math.max(movingBounds.maxY + dy, snapXBounds.maxY) + 18,
    });
  }
  if (snapYTarget !== null && snapYBounds) {
    guides.push({
      axis: 'y',
      pos: snapYTarget,
      from: Math.min(movingBounds.minX + dx, snapYBounds.minX) - 18,
      to: Math.max(movingBounds.maxX + dx, snapYBounds.maxX) + 18,
    });
  }

  return { dx, dy, guides };
}

// ── Shape Anchor Ports & Boundary Intersection ───────────────────────────────

export function getShapeAnchorPoint(shape: ShapeElement, side: AnchorSide): Point2D {
  const cx = shape.x + shape.w / 2;
  const cy = shape.y + shape.h / 2;
  let localPt: Point2D;
  switch (side) {
    case 'top':    localPt = { x: cx, y: shape.y }; break;
    case 'right':  localPt = { x: shape.x + shape.w, y: cy }; break;
    case 'bottom': localPt = { x: cx, y: shape.y + shape.h }; break;
    case 'left':   localPt = { x: shape.x, y: cy }; break;
    case 'center': localPt = { x: cx, y: cy }; break;
  }
  return rotatePoint(localPt, { x: cx, y: cy }, shape.rotation ?? 0);
}

export function getShapeAnchors(shape: ShapeElement): { side: AnchorSide; pt: Point2D }[] {
  return [
    { side: 'top',    pt: getShapeAnchorPoint(shape, 'top') },
    { side: 'right',  pt: getShapeAnchorPoint(shape, 'right') },
    { side: 'bottom', pt: getShapeAnchorPoint(shape, 'bottom') },
    { side: 'left',   pt: getShapeAnchorPoint(shape, 'left') },
    { side: 'center', pt: getShapeAnchorPoint(shape, 'center') },
  ];
}

function getPolygonVerticesLocal(shape: Pick<ShapeElement, 'shape' | 'x' | 'y' | 'w' | 'h'>): Point2D[] | null {
  const { x, y, w, h } = shape;
  const cx = x + w / 2;
  const cy = y + h / 2;
  if (shape.shape === 'diamond') {
    return [
      { x: cx, y },
      { x: x + w, y: cy },
      { x: cx, y: y + h },
      { x, y: cy },
    ];
  }
  if (shape.shape === 'triangle') {
    return [
      { x: cx, y },
      { x: x + w, y: y + h },
      { x, y: y + h },
    ];
  }
  if (shape.shape === 'parallelogram') {
    const skew = Math.min(w * 0.22, h * 0.35);
    return [
      { x: x + skew, y },
      { x: x + w, y },
      { x: x + w - skew, y: y + h },
      { x, y: y + h },
    ];
  }
  if (shape.shape === 'hexagon') {
    const inset = Math.min(w * 0.24, h * 0.45);
    return [
      { x: x + inset, y },
      { x: x + w - inset, y },
      { x: x + w, y: cy },
      { x: x + w - inset, y: y + h },
      { x: x + inset, y: y + h },
      { x, y: cy },
    ];
  }
  return null;
}

function rayPolygonIntersect(origin: Point2D, dir: Point2D, verts: Point2D[]): Point2D | null {
  let bestT = Infinity;
  const n = verts.length;
  for (let i = 0; i < n; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % n];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const denom = dir.x * ey - dir.y * ex;
    if (Math.abs(denom) < 1e-8) continue;
    const t = ((a.x - origin.x) * ey - (a.y - origin.y) * ex) / denom;
    const u = ((a.x - origin.x) * dir.y - (a.y - origin.y) * dir.x) / denom;
    if (t > 0 && u >= -1e-6 && u <= 1 + 1e-6 && t < bestT) {
      bestT = t;
    }
  }
  if (!Number.isFinite(bestT)) return null;
  return { x: origin.x + dir.x * bestT, y: origin.y + dir.y * bestT };
}

/**
 * Exact ray-to-perimeter intersection from a shape's centre toward `toward`,
 * respecting shape rotation and all supported shape kinds.
 */
export function intersectShapeBoundary(shape: ShapeElement, toward: Point2D): Point2D {
  const cx = shape.x + shape.w / 2;
  const cy = shape.y + shape.h / 2;
  const center = { x: cx, y: cy };
  const rx = shape.w / 2;
  const ry = shape.h / 2;
  if (rx <= 0 || ry <= 0) return center;

  const rot = shape.rotation ?? 0;
  const localToward = inverseRotatePoint(toward, center, rot);
  const dx = localToward.x - cx;
  const dy = localToward.y - cy;
  if (dx === 0 && dy === 0) return center;

  let hitLocal: Point2D;
  if (shape.shape === 'ellipse') {
    const t = 1 / Math.hypot(dx / rx, dy / ry);
    hitLocal = { x: cx + dx * t, y: cy + dy * t };
  } else if (shape.shape === 'diamond') {
    const t = 1 / (Math.abs(dx) / rx + Math.abs(dy) / ry);
    hitLocal = { x: cx + dx * t, y: cy + dy * t };
  } else {
    const poly = getPolygonVerticesLocal(shape);
    const polyHit = poly ? rayPolygonIntersect(center, { x: dx, y: dy }, poly) : null;
    if (polyHit) {
      hitLocal = polyHit;
    } else {
      const t = 1 / Math.max(Math.abs(dx) / rx, Math.abs(dy) / ry);
      hitLocal = { x: cx + dx * t, y: cy + dy * t };
    }
  }

  return rotatePoint(hitLocal, center, rot);
}

/**
 * Finds the nearest magnetic anchor port across all shapes within `snapRadius`.
 * Also snaps to `'center'` if `pt` falls inside a shape and no edge port is closer.
 */
export function findSnapAnchor(
  pt: Point2D,
  elements: BoardElement[],
  snapRadius: number,
  excludeId?: string,
): { binding: ElementBinding; pt: Point2D; shape: ShapeElement } | null {
  let bestDistSq = snapRadius * snapRadius;
  let best: { binding: ElementBinding; pt: Point2D; shape: ShapeElement } | null = null;

  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    if (!isShapeElement(el) || el.id === excludeId) continue;

    if (
      pt.x < el.bounds.minX - snapRadius ||
      pt.x > el.bounds.maxX + snapRadius ||
      pt.y < el.bounds.minY - snapRadius ||
      pt.y > el.bounds.maxY + snapRadius
    ) {
      continue;
    }

    for (const anchor of getShapeAnchors(el)) {
      const dx = pt.x - anchor.pt.x;
      const dy = pt.y - anchor.pt.y;
      const dSq = dx * dx + dy * dy;
      if (dSq <= bestDistSq) {
        bestDistSq = dSq;
        best = {
          binding: { elementId: el.id, anchor: anchor.side },
          pt: anchor.pt,
          shape: el,
        };
      }
    }

    if (!best && hitTestShape(el, pt, 0)) {
      best = {
        binding: { elementId: el.id, anchor: 'center' },
        pt: getShapeAnchorPoint(el, 'center'),
        shape: el,
      };
    }
  }

  return best;
}

/**
 * Resolves live world-space endpoints of a connector, projecting `'center'`
 * bindings onto the bound shape's geometric perimeter.
 */
export function resolveConnectorEndpoints(
  conn: ConnectorElement,
  elementsById: Map<string, BoardElement>,
): { start: Point2D; end: Point2D } {
  const startEl = conn.startBinding ? elementsById.get(conn.startBinding.elementId) : undefined;
  const endEl   = conn.endBinding   ? elementsById.get(conn.endBinding.elementId)   : undefined;

  const startShape = startEl && isShapeElement(startEl) ? startEl : null;
  const endShape   = endEl   && isShapeElement(endEl)   ? endEl   : null;

  let rawStart = startShape && conn.startBinding
    ? getShapeAnchorPoint(startShape, conn.startBinding.anchor)
    : conn.start;
  let rawEnd = endShape && conn.endBinding
    ? getShapeAnchorPoint(endShape, conn.endBinding.anchor)
    : conn.end;

  if (startShape && conn.startBinding?.anchor === 'center') {
    rawStart = intersectShapeBoundary(startShape, rawEnd);
  }
  if (endShape && conn.endBinding?.anchor === 'center') {
    rawEnd = intersectShapeBoundary(endShape, rawStart);
  }

  return { start: rawStart, end: rawEnd };
}

// ── Connector Routing (Straight / Orthogonal / Curved) ───────────────────────

/**
 * Builds an orthogonal elbow polyline between `start` and `end`,
 * respecting cardinal port exit/entry directions.
 */
export function buildOrthogonalPath(
  start: Point2D,
  end: Point2D,
  startSide?: AnchorSide,
  endSide?: AnchorSide,
): Point2D[] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.abs(dx) < 1 || Math.abs(dy) < 1) {
    return [start, end];
  }

  const startAxis =
    startSide === 'left' || startSide === 'right' ? 'h'
    : startSide === 'top' || startSide === 'bottom' ? 'v'
    : Math.abs(dx) >= Math.abs(dy) ? 'h' : 'v';

  const endAxis =
    endSide === 'left' || endSide === 'right' ? 'h'
    : endSide === 'top' || endSide === 'bottom' ? 'v'
    : startAxis;

  if (startAxis === 'h' && endAxis === 'h') {
    const midX = (start.x + end.x) / 2;
    return [start, { x: midX, y: start.y }, { x: midX, y: end.y }, end];
  }
  if (startAxis === 'v' && endAxis === 'v') {
    const midY = (start.y + end.y) / 2;
    return [start, { x: start.x, y: midY }, { x: end.x, y: midY }, end];
  }
  if (startAxis === 'h' && endAxis === 'v') {
    return [start, { x: end.x, y: start.y }, end];
  }
  return [start, { x: start.x, y: end.y }, end];
}

function getCubicControlsForConnector(
  start: Point2D,
  end: Point2D,
  startSide?: AnchorSide,
  endSide?: AnchorSide,
): [Point2D, Point2D] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dist = Math.hypot(dx, dy);
  const handleLen = Math.max(36, Math.min(180, dist * 0.42));

  const dirFor = (side: AnchorSide | undefined, fallbackX: number, fallbackY: number): Point2D => {
    switch (side) {
      case 'left':   return { x: -1, y: 0 };
      case 'right':  return { x: 1, y: 0 };
      case 'top':    return { x: 0, y: -1 };
      case 'bottom': return { x: 0, y: 1 };
      default: {
        if (Math.abs(fallbackX) >= Math.abs(fallbackY)) {
          return { x: fallbackX >= 0 ? 1 : -1, y: 0 };
        }
        return { x: 0, y: fallbackY >= 0 ? 1 : -1 };
      }
    }
  };

  const d1 = dirFor(startSide, dx, dy);
  const d2 = dirFor(endSide, -dx, -dy);

  return [
    { x: start.x + d1.x * handleLen, y: start.y + d1.y * handleLen },
    { x: end.x + d2.x * handleLen, y: end.y + d2.y * handleLen },
  ];
}

function sampleCubicBezier(p0: Point2D, c1: Point2D, c2: Point2D, p3: Point2D, segments = 16): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const mt = 1 - t;
    pts.push({
      x: mt ** 3 * p0.x + 3 * mt ** 2 * t * c1.x + 3 * mt * t ** 2 * c2.x + t ** 3 * p3.x,
      y: mt ** 3 * p0.y + 3 * mt ** 2 * t * c1.y + 3 * mt * t ** 2 * c2.y + t ** 3 * p3.y,
    });
  }
  return pts;
}

export function getConnectorPathPoints(
  conn: ConnectorElement,
  start: Point2D,
  end: Point2D,
): Point2D[] {
  if (conn.routing === 'orthogonal') {
    return buildOrthogonalPath(
      start,
      end,
      conn.startBinding?.anchor,
      conn.endBinding?.anchor,
    );
  }
  if (conn.routing === 'curved') {
    const [c1, c2] = getCubicControlsForConnector(
      start,
      end,
      conn.startBinding?.anchor,
      conn.endBinding?.anchor,
    );
    return sampleCubicBezier(start, c1, c2, end, 18);
  }
  return [start, end];
}

export function computeConnectorBounds(
  conn: ConnectorElement,
  start: Point2D = conn.start,
  end: Point2D = conn.end,
): Bounds {
  const pts = getConnectorPathPoints(conn, start, end);
  let minX = pts[0].x;
  let minY = pts[0].y;
  let maxX = pts[0].x;
  let maxY = pts[0].y;
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].x < minX) minX = pts[i].x;
    if (pts[i].y < minY) minY = pts[i].y;
    if (pts[i].x > maxX) maxX = pts[i].x;
    if (pts[i].y > maxY) maxY = pts[i].y;
  }
  const pad = Math.max(8, conn.strokeWidth * 3);
  return {
    minX: minX - pad,
    minY: minY - pad,
    maxX: maxX + pad,
    maxY: maxY + pad,
  };
}

// ── Hit Testing ──────────────────────────────────────────────────────────────

function pointInPolygon(pt: Point2D, verts: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
    const xi = verts[i].x, yi = verts[i].y;
    const xj = verts[j].x, yj = verts[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function hitTestShape(shape: ShapeElement, pt: Point2D, radius: number): boolean {
  const r = Math.max(0, radius) + shape.strokeWidth / 2;
  if (
    pt.x < shape.bounds.minX - r ||
    pt.x > shape.bounds.maxX + r ||
    pt.y < shape.bounds.minY - r ||
    pt.y > shape.bounds.maxY + r
  ) {
    return false;
  }

  const center = getShapeCenter(shape);
  const local = inverseRotatePoint(pt, center, shape.rotation ?? 0);

  // Fast local bounding box reject
  if (
    local.x < shape.x - r ||
    local.x > shape.x + shape.w + r ||
    local.y < shape.y - r ||
    local.y > shape.y + shape.h + r
  ) {
    return false;
  }

  const rx = Math.max(1, shape.w / 2);
  const ry = Math.max(1, shape.h / 2);
  const nx = (local.x - center.x) / (rx + r);
  const ny = (local.y - center.y) / (ry + r);

  if (shape.shape === 'ellipse') {
    return nx * nx + ny * ny <= 1;
  }
  if (shape.shape === 'diamond') {
    return Math.abs(nx) + Math.abs(ny) <= 1;
  }
  const poly = getPolygonVerticesLocal(shape);
  if (poly) {
    if (pointInPolygon(local, poly)) return true;
    const rSq = r * r;
    for (let i = 0; i < poly.length; i++) {
      if (pointToSegmentDistSq(local, poly[i], poly[(i + 1) % poly.length]) <= rSq) {
        return true;
      }
    }
    return false;
  }
  return true;
}

export function hitTestConnector(
  conn: ConnectorElement,
  pt: Point2D,
  radius: number,
  elementsById?: Map<string, BoardElement>,
): boolean {
  const { start, end } = elementsById
    ? resolveConnectorEndpoints(conn, elementsById)
    : { start: conn.start, end: conn.end };
  const pts = getConnectorPathPoints(conn, start, end);
  const r = Math.max(0, radius) + conn.strokeWidth / 2;
  const rSq = r * r;
  for (let i = 0; i < pts.length - 1; i++) {
    if (pointToSegmentDistSq(pt, pts[i], pts[i + 1]) <= rSq) {
      return true;
    }
  }
  return false;
}

export function hitTestElement(
  el: BoardElement,
  pt: Point2D,
  radius: number,
  elementsById?: Map<string, BoardElement>,
): boolean {
  if (isShapeElement(el)) return hitTestShape(el, pt, radius);
  if (isConnectorElement(el)) return hitTestConnector(el, pt, radius, elementsById);
  return hitTestStroke(el, pt, radius);
}

export function translateElement(el: BoardElement, dx: number, dy: number): BoardElement {
  if (isShapeElement(el)) {
    const x = el.x + dx;
    const y = el.y + dy;
    return {
      ...el,
      x,
      y,
      bounds: computeShapeBounds({ x, y, w: el.w, h: el.h, rotation: el.rotation }),
    };
  }
  if (isConnectorElement(el)) {
    const start = { x: el.start.x + dx, y: el.start.y + dy };
    const end   = { x: el.end.x + dx, y: el.end.y + dy };
    return {
      ...el,
      start,
      end,
      bounds: computeConnectorBounds(el, start, end),
    };
  }
  const points = el.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
  return {
    ...el,
    points,
    bounds: computeBounds(points),
  };
}

/**
 * Recomputes bounds & endpoints of any connectors attached to moved/resized/rotated shapes.
 */
export function syncBoundConnectors(elements: BoardElement[]): Map<string, ConnectorElement> {
  const byId = new Map<string, BoardElement>();
  for (const el of elements) byId.set(el.id, el);

  const updated = new Map<string, ConnectorElement>();
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (!isConnectorElement(el) || (!el.startBinding && !el.endBinding)) continue;
    const { start, end } = resolveConnectorEndpoints(el, byId);
    const next: ConnectorElement = {
      ...el,
      start,
      end,
      bounds: computeConnectorBounds(el, start, end),
    };
    elements[i] = next;
    updated.set(el.id, next);
  }
  return updated;
}

// ── Canvas 2D Element Rendering ──────────────────────────────────────────────

function applyStrokeStyle(
  ctx: CanvasRenderingContext2D,
  style: StrokeStyle | undefined,
  strokeWidth: number,
): void {
  if (style === 'dashed') {
    ctx.setLineDash([Math.max(6, strokeWidth * 3.5), Math.max(4, strokeWidth * 2.2)]);
  } else if (style === 'dotted') {
    ctx.setLineDash([0.5, Math.max(4, strokeWidth * 2.4)]);
  } else {
    ctx.setLineDash([]);
  }
}

export function getConnectorMidpoint(
  conn: ConnectorElement,
  elementsById?: Map<string, BoardElement>,
): Point2D {
  const { start, end } = elementsById
    ? resolveConnectorEndpoints(conn, elementsById)
    : { start: conn.start, end: conn.end };
  const pts = getConnectorPathPoints(conn, start, end);
  if (pts.length === 2) {
    return { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
  }
  if (conn.routing === 'curved') {
    const mid = pts[Math.floor(pts.length / 2)];
    return { x: mid.x, y: mid.y };
  }
  const midIdx = Math.floor(pts.length / 2);
  return {
    x: (pts[midIdx - 1].x + pts[midIdx].x) / 2,
    y: (pts[midIdx - 1].y + pts[midIdx].y) / 2,
  };
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const result: string[] = [];
  const paragraphs = text.split('\n');
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      result.push('');
      continue;
    }
    let line = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${line} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        line = candidate;
      } else {
        result.push(line);
        line = words[i];
      }
    }
    result.push(line);
  }
  return result;
}

function traceShapePath(ctx: CanvasRenderingContext2D, shape: ShapeElement): void {
  const { x, y, w, h } = shape;
  const cx = x + w / 2;
  const cy = y + h / 2;

  ctx.beginPath();
  if (shape.shape === 'ellipse') {
    ctx.ellipse(cx, cy, Math.max(0.5, w / 2), Math.max(0.5, h / 2), 0, 0, Math.PI * 2);
    return;
  }
  if (shape.shape === 'pill') {
    const r = Math.min(w / 2, h / 2);
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, r);
    } else {
      ctx.rect(x, y, w, h);
    }
    return;
  }
  if (shape.shape === 'cylinder') {
    const ry = Math.min(h * 0.16, 20, w * 0.25);
    const rx = Math.max(0.5, w / 2);
    ctx.ellipse(cx, y + ry, rx, ry, 0, Math.PI, 0, false);
    ctx.lineTo(x + w, y + h - ry);
    ctx.ellipse(cx, y + h - ry, rx, ry, 0, 0, Math.PI, false);
    ctx.closePath();
    return;
  }
  const poly = getPolygonVerticesLocal(shape);
  if (poly) {
    ctx.moveTo(poly[0].x, poly[0].y);
    for (let i = 1; i < poly.length; i++) {
      ctx.lineTo(poly[i].x, poly[i].y);
    }
    ctx.closePath();
    return;
  }
  const defaultR = Math.min(10, w * 0.2, h * 0.2);
  const r = shape.cornerRadius !== undefined
    ? Math.max(0, Math.min(shape.cornerRadius, w * 0.5, h * 0.5))
    : defaultR;
  if (r > 0 && typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.rect(x, y, w, h);
  }
}

export function renderShapeElement(
  ctx: CanvasRenderingContext2D,
  shape: ShapeElement,
  theme: PaperTheme = 'dark',
): void {
  const { x, y, w, h, color, strokeWidth, strokeStyle, fill, label } = shape;
  if (w < 0.5 && h < 0.5) return;

  const cx = x + w / 2;
  const cy = y + h / 2;
  const rot = shape.rotation ?? 0;

  ctx.save();
  if (rot) {
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.translate(-cx, -cy);
  }

  ctx.strokeStyle = color;
  ctx.lineWidth   = strokeWidth;
  ctx.lineJoin    = 'round';
  ctx.lineCap     = 'round';

  traceShapePath(ctx, shape);

  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  applyStrokeStyle(ctx, strokeStyle, strokeWidth);
  ctx.stroke();

  // Draw cylinder top cap rim so it reads unmistakably as a database node
  if (shape.shape === 'cylinder') {
    const ry = Math.min(h * 0.16, 20, w * 0.25);
    const rx = Math.max(0.5, w / 2);
    ctx.beginPath();
    ctx.ellipse(cx, y + ry, rx, ry, 0, 0, Math.PI * 2);
    if (fill) {
      ctx.fillStyle = theme === 'light' ? 'rgba(255, 255, 255, 0.28)' : 'rgba(255, 255, 255, 0.06)';
      ctx.fill();
    }
    ctx.stroke();
  }

  ctx.setLineDash([]);

  if (label && label.trim().length > 0) {
    const fontSize = Math.max(12, Math.min(20, Math.round(Math.min(w, h) * 0.22)));
    ctx.font = `500 ${fontSize}px system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = theme === 'light' ? '#0f172a' : '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const safeW =
      shape.shape === 'diamond' ? Math.max(24, w * 0.56)
      : shape.shape === 'triangle' ? Math.max(24, w * 0.58)
      : shape.shape === 'ellipse' ? Math.max(24, w * 0.72)
      : shape.shape === 'hexagon' || shape.shape === 'parallelogram' ? Math.max(24, w * 0.7)
      : Math.max(24, w - 20);

    const lines = wrapTextLines(ctx, label.trim(), safeW);
    const lineHeight = fontSize * 1.25;
    const totalH = lines.length * lineHeight;
    const yOffset =
      shape.shape === 'triangle' ? h * 0.14
      : shape.shape === 'cylinder' ? Math.min(h * 0.1, 10)
      : 0;
    const startY = cy + yOffset - totalH / 2 + lineHeight / 2;

    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], cx, startY + i * lineHeight);
    }
  }

  ctx.restore();
}

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  tip: Point2D,
  from: Point2D,
  headLen: number,
  headAngle: number,
): void {
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.lineTo(
    tip.x - headLen * Math.cos(angle - headAngle),
    tip.y - headLen * Math.sin(angle - headAngle),
  );
  ctx.lineTo(
    tip.x - headLen * Math.cos(angle + headAngle),
    tip.y - headLen * Math.sin(angle + headAngle),
  );
  ctx.closePath();
  ctx.fill();
}

export function renderConnectorElement(
  ctx: CanvasRenderingContext2D,
  conn: ConnectorElement,
  elementsById?: Map<string, BoardElement>,
  theme: PaperTheme = 'dark',
): void {
  const { start, end } = elementsById
    ? resolveConnectorEndpoints(conn, elementsById)
    : { start: conn.start, end: conn.end };
  const pts = getConnectorPathPoints(conn, start, end);
  if (pts.length < 2) return;

  ctx.save();
  ctx.strokeStyle = conn.color;
  ctx.fillStyle   = conn.color;
  ctx.lineWidth   = conn.strokeWidth;
  ctx.lineCap     = 'round';
  ctx.lineJoin    = 'round';

  const headLen = Math.max(10, conn.strokeWidth * 3.5);
  const headAngle = Math.PI / 6.5;

  const endPrev = pts[pts.length - 2];
  const endTip  = pts[pts.length - 1];
  const endDx   = endTip.x - endPrev.x;
  const endDy   = endTip.y - endPrev.y;
  const endSegLen = Math.hypot(endDx, endDy);

  const startNext = pts[1];
  const startTip  = pts[0];
  const startDx   = startTip.x - startNext.x;
  const startDy   = startTip.y - startNext.y;
  const startSegLen = Math.hypot(startDx, startDy);

  const hasEndArrow = conn.variant === 'arrow' && endSegLen > 1;
  const hasStartArrow = Boolean(conn.startArrow) && startSegLen > 1;

  const drawPts = pts.map((p) => ({ ...p }));
  if (hasEndArrow && endSegLen > 4) {
    const trim = Math.min(endSegLen * 0.4, headLen * 0.65);
    drawPts[drawPts.length - 1] = {
      x: endTip.x - (endDx / endSegLen) * trim,
      y: endTip.y - (endDy / endSegLen) * trim,
    };
  }
  if (hasStartArrow && startSegLen > 4) {
    const trim = Math.min(startSegLen * 0.4, headLen * 0.65);
    drawPts[0] = {
      x: startTip.x - (startDx / startSegLen) * trim,
      y: startTip.y - (startDy / startSegLen) * trim,
    };
  }

  ctx.beginPath();
  ctx.moveTo(drawPts[0].x, drawPts[0].y);
  if (drawPts.length === 2) {
    ctx.lineTo(drawPts[1].x, drawPts[1].y);
  } else if (conn.routing === 'curved') {
    for (let i = 1; i < drawPts.length; i++) {
      ctx.lineTo(drawPts[i].x, drawPts[i].y);
    }
  } else {
    // Smooth rounded elbow corners on orthogonal workflow connectors
    for (let i = 1; i < drawPts.length - 1; i++) {
      const p0 = drawPts[i - 1];
      const p1 = drawPts[i];
      const p2 = drawPts[i + 1];
      const d1 = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      const d2 = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const cornerR = Math.min(10, d1 * 0.45, d2 * 0.45);
      ctx.arcTo(p1.x, p1.y, p2.x, p2.y, cornerR);
    }
    const last = drawPts[drawPts.length - 1];
    ctx.lineTo(last.x, last.y);
  }
  applyStrokeStyle(ctx, conn.strokeStyle, conn.strokeWidth);
  ctx.stroke();
  ctx.setLineDash([]);

  if (hasEndArrow) {
    drawArrowhead(ctx, endTip, endPrev, headLen, headAngle);
  }
  if (hasStartArrow) {
    drawArrowhead(ctx, startTip, startNext, headLen, headAngle);
  }

  if (conn.label && conn.label.trim().length > 0) {
    const mid = getConnectorMidpoint(conn, elementsById);
    const text = conn.label.trim();
    ctx.font = '500 13px system-ui, -apple-system, sans-serif';
    const metrics = ctx.measureText(text);
    const padX = 7;
    const boxW = metrics.width + padX * 2;
    const boxH = 22;
    ctx.fillStyle = theme === 'light' ? 'rgba(247, 244, 235, 0.94)' : 'rgba(6, 9, 15, 0.9)';
    if (typeof ctx.roundRect === 'function') {
      ctx.beginPath();
      ctx.roundRect(mid.x - boxW / 2, mid.y - boxH / 2, boxW, boxH, 6);
      ctx.fill();
    } else {
      ctx.fillRect(mid.x - boxW / 2, mid.y - boxH / 2, boxW, boxH);
    }
    ctx.fillStyle = theme === 'light' ? '#0f172a' : '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, mid.x, mid.y);
  }

  ctx.restore();
}

export function renderBoardElement(
  ctx: CanvasRenderingContext2D,
  el: BoardElement,
  elementsById?: Map<string, BoardElement>,
  strokePathCache?: WeakMap<Stroke, Path2D>,
  theme: PaperTheme = 'dark',
): void {
  if (isShapeElement(el)) {
    renderShapeElement(ctx, el, theme);
    return;
  }
  if (isConnectorElement(el)) {
    renderConnectorElement(ctx, el, elementsById, theme);
    return;
  }
  const cachedPath = strokePathCache ? (strokePathCache.get(el) ?? null) : null;
  renderSmoothStroke(ctx, el, cachedPath);
}

export function elementIntersectsBounds(el: BoardElement, viewBounds: Bounds): boolean {
  return boundsIntersect(el.bounds, viewBounds);
}
