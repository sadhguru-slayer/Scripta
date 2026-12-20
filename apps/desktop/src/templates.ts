import {
  computeConnectorBounds,
  computeShapeBounds,
  type BackgroundType,
  type BoardElement,
  type ConnectorElement,
  type ShapeElement,
} from '@scripta/shared';

export interface PageTemplate {
  id: string;
  name: string;
  description: string;
  bgType: BackgroundType;
  accent: string;
  build: () => BoardElement[];
}

function makeShape(
  id: string,
  shape: 'rect' | 'ellipse' | 'diamond',
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  label: string,
  fill?: string,
  strokeStyle?: 'solid' | 'dashed' | 'dotted',
): ShapeElement {
  return {
    id,
    kind: 'shape',
    shape,
    x,
    y,
    w,
    h,
    color,
    strokeWidth: 2.4,
    strokeStyle: strokeStyle ?? 'solid',
    fill,
    label,
    bounds: computeShapeBounds({ x, y, w, h }),
    createdAt: Date.now(),
  };
}

function makeArrow(
  id: string,
  fromId: string,
  fromAnchor: 'top' | 'right' | 'bottom' | 'left',
  toId: string,
  toAnchor: 'top' | 'right' | 'bottom' | 'left',
  sx: number,
  sy: number,
  ex: number,
  ey: number,
  color: string,
  label?: string,
): ConnectorElement {
  const conn: ConnectorElement = {
    id,
    kind: 'connector',
    variant: 'arrow',
    routing: 'straight',
    start: { x: sx, y: sy },
    end: { x: ex, y: ey },
    startBinding: { elementId: fromId, anchor: fromAnchor },
    endBinding: { elementId: toId, anchor: toAnchor },
    color,
    strokeWidth: 2.2,
    strokeStyle: 'solid',
    label,
    bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
    createdAt: Date.now(),
  };
  conn.bounds = computeConnectorBounds(conn);
  return conn;
}

function uid(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export const PAGE_TEMPLATES: PageTemplate[] = [
  {
    id: 'blank-dots',
    name: 'Dot Grid Canvas',
    description: 'Clean infinite sheet for freehand notes.',
    bgType: 'dots',
    accent: '#38bdf8',
    build: () => [],
  },
  {
    id: 'dsa-tree',
    name: 'DSA Tree / Graph',
    description: 'Starter binary tree nodes with snapped arrows.',
    bgType: 'dots',
    accent: '#34d399',
    build: () => {
      const root = uid('sh');
      const left = uid('sh');
      const right = uid('sh');
      const ll = uid('sh');
      const lr = uid('sh');
      return [
        makeShape(root, 'ellipse', 520, 120, 110, 76, '#38bdf8', 'Root', 'rgba(56, 189, 248, 0.16)'),
        makeShape(left, 'ellipse', 320, 290, 110, 76, '#34d399', 'Left', 'rgba(52, 211, 153, 0.16)'),
        makeShape(right, 'ellipse', 720, 290, 110, 76, '#fbbf24', 'Right', 'rgba(251, 191, 36, 0.16)'),
        makeShape(ll, 'ellipse', 210, 460, 96, 68, '#f8fafc', 'Leaf A', 'rgba(15, 23, 42, 0.78)'),
        makeShape(lr, 'ellipse', 430, 460, 96, 68, '#f8fafc', 'Leaf B', 'rgba(15, 23, 42, 0.78)'),
        makeArrow(uid('cn'), root, 'bottom', left, 'top', 575, 196, 375, 290, '#38bdf8'),
        makeArrow(uid('cn'), root, 'bottom', right, 'top', 575, 196, 775, 290, '#38bdf8'),
        makeArrow(uid('cn'), left, 'bottom', ll, 'top', 375, 366, 258, 460, '#34d399'),
        makeArrow(uid('cn'), left, 'bottom', lr, 'top', 375, 366, 478, 460, '#34d399'),
      ];
    },
  },
  {
    id: 'system-design',
    name: 'System Design',
    description: 'Client → API → Service → Database flow.',
    bgType: 'grid',
    accent: '#a78bfa',
    build: () => {
      const client = uid('sh');
      const api = uid('sh');
      const cache = uid('sh');
      const db = uid('sh');
      return [
        makeShape(client, 'rect', 140, 220, 160, 84, '#38bdf8', 'Client / Phone', 'rgba(56, 189, 248, 0.16)'),
        makeShape(api, 'rect', 410, 220, 170, 84, '#34d399', 'API Server', 'rgba(52, 211, 153, 0.16)'),
        makeShape(cache, 'diamond', 700, 120, 140, 100, '#fbbf24', 'Cache?', 'rgba(251, 191, 36, 0.16)'),
        makeShape(db, 'rect', 690, 320, 160, 84, '#fb7185', 'SQLite / DB', 'rgba(251, 113, 133, 0.16)'),
        makeArrow(uid('cn'), client, 'right', api, 'left', 300, 262, 410, 262, '#38bdf8', 'HTTPS / WS'),
        makeArrow(uid('cn'), api, 'right', cache, 'left', 580, 262, 700, 170, '#fbbf24', 'Read'),
        makeArrow(uid('cn'), api, 'right', db, 'left', 580, 262, 690, 362, '#fb7185', 'Write'),
      ];
    },
  },
  {
    id: 'study-notes',
    name: 'Study Sheet',
    description: 'Lined page with structured Key Ideas boxes.',
    bgType: 'lined',
    accent: '#fbbf24',
    build: () => [
      makeShape(uid('sh'), 'rect', 120, 110, 680, 64, '#38bdf8', 'Topic / Date', 'rgba(56, 189, 248, 0.12)'),
      makeShape(uid('sh'), 'rect', 120, 200, 210, 340, '#94a3b8', 'Key Terms', 'rgba(15, 23, 42, 0.5)', 'dashed'),
      makeShape(uid('sh'), 'rect', 354, 200, 446, 340, '#94a3b8', 'Notes & Diagrams', 'rgba(15, 23, 42, 0.5)', 'dashed'),
    ],
  },
];
