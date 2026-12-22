import { useEffect, useRef, useState } from 'react';
import type { AuthUser } from './api';
import { assetUrl } from './assets';
import { ArrowSvg, BgSvg, EraserSvg, PenSvg, RectSvg, UndoSvg } from './icons';

export interface LandingPageProps {
  onStart: () => void;
  onTour: () => void;
  onConnect: () => void;
  onSkip: () => void;
  authUser?: AuthUser | null;
  onOpenAuth?: (mode: 'login' | 'register') => void;
}

const STEPS = [
  {
    n: '01',
    title: 'Open on your laptop',
    body: 'Launch Scripta right in your browser with infinite canvas notebooks and instant local persistence.',
  },
  {
    n: '02',
    title: 'Scan the QR code',
    body: 'Pair any phone over Wi-Fi in seconds — zero app store installs, zero cables, zero configuration.',
  },
  {
    n: '03',
    title: 'Draw anywhere',
    body: 'Your phone becomes a low-latency wireless stylus pad while your laptop displays crisp vector ink.',
  },
];

const SHORTCUTS = [
  { key: 'V', label: 'Select' },
  { key: 'P', label: 'Pen' },
  { key: 'R', label: 'Rectangle' },
  { key: 'A', label: 'Arrow' },
  { key: 'E', label: 'Eraser' },
  { key: '⌘/Ctrl Z', label: 'Undo' },
  { key: 'Space + Drag', label: 'Pan' },
];

export function LandingPage({
  onStart,
  onTour,
  onConnect,
  onSkip,
  authUser = null,
  onOpenAuth,
}: LandingPageProps) {
  return (
    <div style={pageStyle}>
      <div style={dotLayerStyle} />
      <div style={glowTopStyle} />
      <div style={glowRightStyle} />

      <nav className="sc-landing-nav" aria-label="Primary navigation">
        <div style={navInnerStyle}>
          <a href="#top" style={navBrandStyle}>
            <div style={navLogoWrapStyle}>
              <img src={assetUrl('logo_with_text.png')} alt="Scripta" style={logoImgStyle} />
            </div>
          </a>

          <div style={navLinksStyle}>
            <a href="#how-it-works" style={navLinkStyle}>How it works</a>
            <a href="#features" style={navLinkStyle}>Features</a>
            <a href="#sync" style={navLinkStyle}>Sync</a>
          </div>

          <div style={navActionsStyle}>
            {authUser ? (
              <button type="button" onClick={onStart} className="sc-btn" style={navPrimaryBtnStyle}>
                Open workspace →
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => (onOpenAuth ? onOpenAuth('login') : onStart())}
                  className="sc-btn"
                  style={navGhostBtnStyle}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => (onOpenAuth ? onOpenAuth('register') : onStart())}
                  className="sc-btn"
                  style={navPrimaryBtnStyle}
                >
                  Get started
                </button>
              </>
            )}
          </div>
        </div>
      </nav>

      <main id="top" style={contentStyle}>
        <section style={heroSectionStyle}>
          <div style={heroCopyStyle}>
            <span style={eyebrowBadgeStyle}>
              <span style={eyebrowDotStyle} />
              No app install · Works with any phone
            </span>
            <h1 style={heroTitleStyle}>
              Your phone is the pen.
              <br />
              <span style={heroAccentStyle}>Your laptop is the canvas.</span>
            </h1>
            <p style={heroSubtitleStyle}>
              Turn any smartphone into a wireless drawing tablet for a crisp, infinite whiteboard —
              built for DSA diagrams, handwritten notes, system architecture, and fast visual thinking.
            </p>
            <div style={ctaRowStyle}>
              <button type="button" onClick={onStart} className="sc-btn" style={primaryBtnStyle}>
                {authUser ? 'Open notebooks' : 'Start drawing'}
              </button>
              <button type="button" onClick={onTour} className="sc-btn" style={secondaryBtnStyle}>
                Take the tour
              </button>
              <button type="button" onClick={onConnect} className="sc-btn" style={ghostBtnStyle}>
                Connect phone
              </button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', marginTop: 2 }}>
              <button type="button" onClick={onSkip} style={skipLinkStyle}>
                Skip to board →
              </button>
              <span style={{ fontSize: 12, color: '#475569' }}>
                SQLite storage · Live WebSocket sync · Private accounts
              </span>
            </div>
          </div>

          <div className="sc-hero-visual">
            <HeroDeviceDiagram />
          </div>
        </section>

        <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={sectionHeaderCompactStyle}>
            <span style={sectionEyebrowStyle}>Interactive sandbox</span>
            <span style={{ fontSize: 12.5, color: '#64748b' }}>
              No sign-in required — sketch right on this page
            </span>
          </div>
          <MiniSketchPad />
        </section>

        <section id="how-it-works" style={sectionBlockStyle}>
          <div style={sectionHeadingWrapStyle}>
            <span style={sectionEyebrowStyle}>How it works</span>
            <h2 style={sectionTitleStyle}>From pocket to whiteboard in 10 seconds</h2>
          </div>
          <div style={stepsGridStyle}>
            {STEPS.map((s) => (
              <div key={s.n} style={stepCardStyle}>
                <div style={stepNumberStyle}>{s.n}</div>
                <strong style={cardTitleStyle}>{s.title}</strong>
                <span style={cardBodyStyle}>{s.body}</span>
              </div>
            ))}
          </div>
        </section>

        <section id="features" style={sectionBlockStyle}>
          <div style={sectionHeadingWrapStyle}>
            <span style={sectionEyebrowStyle}>Built for clarity</span>
            <h2 style={sectionTitleStyle}>Everything you need for diagrams and notes</h2>
          </div>

          <div className="sc-bento-grid">
            <div style={{ ...bentoCardStyle, gridColumn: 'span 2' }}>
              <span style={iconWrapStyle}>
                <PenSvg />
              </span>
              <strong style={cardTitleStyle}>Wireless pressure-aware tablet</strong>
              <span style={cardBodyStyle}>
                Handwriting assistance smooths touch jitter while preserving sharp corners on letters,
                flowcharts, and equations. Adjust smoothing and cursor glide in real time.
              </span>
              <div style={bentoBadgeRowStyle}>
                <span style={miniTagStyle}>Sub-frame WebSocket</span>
                <span style={miniTagStyle}>Adaptive stabilization</span>
                <span style={miniTagStyle}>Writing window ratio</span>
              </div>
            </div>

            <div style={bentoCardStyle}>
              <span style={iconWrapStyle}>
                <BgSvg bg="dots" />
              </span>
              <strong style={cardTitleStyle}>Infinite canvas</strong>
              <span style={cardBodyStyle}>
                Pan and zoom smoothly across dots, grid, lined, or plain backgrounds in dark obsidian or warm paper themes.
              </span>
            </div>

            <div style={bentoCardStyle}>
              <span style={iconWrapStyle}>
                <ArrowSvg />
              </span>
              <strong style={cardTitleStyle}>Shapes & smart connectors</strong>
              <span style={cardBodyStyle}>
                Rectangles, diamonds, cylinders, and magnetic arrows that snap cleanly for crisp DSA and architecture diagrams.
              </span>
            </div>

            <div id="sync" style={bentoCardStyle}>
              <span style={iconWrapStyle}>
                <UndoSvg />
              </span>
              <strong style={cardTitleStyle}>Persistent SQLite storage</strong>
              <span style={cardBodyStyle}>
                Every stroke auto-saves with offline draft recovery, real SVG thumbnails, and one-click JSON backups.
              </span>
            </div>

            <div style={bentoCardStyle}>
              <span style={iconWrapStyle}>
                <ShieldIcon />
              </span>
              <strong style={cardTitleStyle}>Private user accounts</strong>
              <span style={cardBodyStyle}>
                PBKDF2 password hashing, HttpOnly session cookies, active device management, and per-user notebook isolation.
              </span>
            </div>
          </div>
        </section>

        <section style={shortcutsStripStyle} aria-label="Keyboard shortcuts preview">
          <div style={{ fontSize: 12, fontWeight: 600, color: '#cbd5e1', whiteSpace: 'nowrap' }}>
            Fast keyboard flow
          </div>
          <div style={shortcutsListStyle}>
            {SHORTCUTS.map((sc) => (
              <span key={sc.key} style={shortcutChipStyle}>
                <kbd style={kbdStyle}>{sc.key}</kbd>
                <span>{sc.label}</span>
              </span>
            ))}
          </div>
        </section>

        <section style={bottomCtaCardStyle}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxWidth: 520 }}>
            <h2 style={{ margin: 0, fontSize: 'clamp(20px, 3vw, 26px)', color: '#f8fafc', letterSpacing: -0.4 }}>
              Ready to sketch your next idea?
            </h2>
            <p style={{ margin: 0, fontSize: 13.5, color: '#94a3b8', lineHeight: 1.55 }}>
              Open your workspace, organize diagrams into notebooks, and connect your phone whenever you want to write by hand.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" onClick={onStart} className="sc-btn" style={primaryBtnStyle}>
              {authUser ? 'Open workspace' : 'Start drawing free'}
            </button>
            <button type="button" onClick={onConnect} className="sc-btn" style={secondaryBtnStyle}>
              Pair phone
            </button>
          </div>
        </section>

        <footer style={footerStyle}>
          <span>Scripta · Persistent SQLite storage · Live SVG previews</span>
          <span>Replay this page anytime from the logo or Help menu</span>
        </footer>
      </main>
    </div>
  );
}

function HeroDeviceDiagram() {
  return (
    <div style={diagramShellStyle}>
      <div style={diagramGlowStyle} />
      <svg
        viewBox="0 0 460 280"
        width="100%"
        height="100%"
        role="img"
        aria-label="Laptop canvas receiving live strokes from a paired smartphone"
        style={{ display: 'block', position: 'relative', zIndex: 1 }}
      >
        <defs>
          <pattern id="sc-hero-dots" width="16" height="16" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="1" fill="#1e293b" />
          </pattern>
          <linearGradient id="sc-screen-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#0b1220" />
            <stop offset="100%" stopColor="#0f172a" />
          </linearGradient>
        </defs>

        {/* Laptop body */}
        <rect x="20" y="28" width="290" height="186" rx="14" fill="#1e293b" stroke="#334155" strokeWidth="1.5" />
        <rect x="30" y="38" width="270" height="166" rx="8" fill="url(#sc-screen-grad)" />
        <rect x="30" y="38" width="270" height="166" rx="8" fill="url(#sc-hero-dots)" opacity="0.9" />
        <rect x="8" y="216" width="314" height="12" rx="6" fill="#1e293b" stroke="#334155" strokeWidth="1.2" />

        {/* Mini toolbar inside laptop */}
        <rect x="92" y="48" width="146" height="18" rx="9" fill="#0f172a" stroke="#334155" strokeWidth="1" />
        <circle cx="108" cy="57" r="3" fill="#38bdf8" />
        <circle cx="122" cy="57" r="3" fill="#64748b" />
        <circle cx="136" cy="57" r="3" fill="#64748b" />
        <rect x="148" y="54" width="14" height="6" rx="2" fill="#34d399" opacity="0.85" />
        <rect x="168" y="54" width="14" height="6" rx="2" fill="#fbbf24" opacity="0.85" />
        <rect x="188" y="54" width="36" height="6" rx="3" fill="#1e293b" />

        {/* Diagram shapes on laptop canvas */}
        <rect x="52" y="88" width="68" height="36" rx="8" fill="rgba(56,189,248,0.12)" stroke="#38bdf8" strokeWidth="1.8" />
        <line x1="66" y1="106" x2="106" y2="106" stroke="#bae6fd" strokeWidth="2.5" strokeLinecap="round" />

        <polygon points="184,84 222,106 184,128 146,106" fill="rgba(52,211,153,0.12)" stroke="#34d399" strokeWidth="1.8" strokeLinejoin="round" />
        <line x1="120" y1="106" x2="145" y2="106" stroke="#94a3b8" strokeWidth="1.6" strokeLinecap="round" />

        <rect x="234" y="138" width="48" height="44" rx="8" fill="rgba(251,191,36,0.1)" stroke="#fbbf24" strokeWidth="1.8" />
        <path d="M 184 128 L 184 160 L 233 160" fill="none" stroke="#94a3b8" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />

        {/* Handwriting stroke */}
        <path
          d="M 56 164 C 72 146, 90 180, 108 158 C 122 140, 134 172, 152 156"
          fill="none"
          stroke="#38bdf8"
          strokeWidth="2.8"
          strokeLinecap="round"
        />

        {/* Wireless connection arc */}
        <path
          d="M 310 120 C 332 104, 344 104, 360 120"
          fill="none"
          stroke="#38bdf8"
          strokeWidth="2"
          strokeDasharray="4 4"
          opacity="0.85"
        />
        <circle cx="335" cy="108" r="10" fill="#0f172a" stroke="#38bdf8" strokeWidth="1.4" />
        <path d="M 331 108 L 339 108 M 336 105 L 339 108 L 336 111" fill="none" stroke="#7dd3fc" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />

        {/* Phone tablet */}
        <rect x="358" y="64" width="84" height="162" rx="16" fill="#1e293b" stroke="#475569" strokeWidth="1.5" />
        <rect x="366" y="76" width="68" height="138" rx="9" fill="#0b1220" stroke="#1e293b" strokeWidth="1" />
        <rect x="386" y="82" width="28" height="4" rx="2" fill="#334155" />
        <rect x="372" y="96" width="56" height="96" rx="6" fill="rgba(56,189,248,0.08)" stroke="#38bdf8" strokeWidth="1.2" strokeDasharray="3 3" />
        <path
          d="M 380 156 C 388 134, 400 166, 412 138"
          fill="none"
          stroke="#38bdf8"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <circle cx="412" cy="138" r="4" fill="#e0f2fe" stroke="#38bdf8" strokeWidth="2" />
      </svg>
    </div>
  );
}

type PadTool = 'pen' | 'rect' | 'arrow' | 'eraser';
const PAD_COLORS = ['#f8fafc', '#38bdf8', '#34d399', '#fbbf24', '#fb7185'];

function MiniSketchPad() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const snapshotRef = useRef<ImageData | null>(null);
  const startPtRef = useRef<{ x: number; y: number } | null>(null);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const drawingRef = useRef(false);

  const [tool, setTool] = useState<PadTool>('pen');
  const [inkColor, setInkColor] = useState(PAD_COLORS[1]);
  const [padBg, setPadBg] = useState<'dots' | 'grid'>('dots');
  const [hasDrawn, setHasDrawn] = useState(false);

  const resizeCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const nextW = Math.max(1, Math.round(rect.width * dpr));
    const nextH = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width === nextW && canvas.height === nextH) return;
    canvas.width = nextW;
    canvas.height = nextH;
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  useEffect(() => {
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
    return () => window.removeEventListener('resize', resizeCanvas);
  }, []);

  const getLocalPt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const drawArrow = (
    ctx: CanvasRenderingContext2D,
    from: { x: number; y: number },
    to: { x: number; y: number },
  ) => {
    const headLen = 11;
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(to.x, to.y);
    ctx.lineTo(to.x - headLen * Math.cos(angle - Math.PI / 6), to.y - headLen * Math.sin(angle - Math.PI / 6));
    ctx.moveTo(to.x, to.y);
    ctx.lineTo(to.x - headLen * Math.cos(angle + Math.PI / 6), to.y - headLen * Math.sin(angle + Math.PI / 6));
    ctx.stroke();
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getLocalPt(e);
    startPtRef.current = pt;
    lastPtRef.current = pt;
    setHasDrawn(true);

    if (tool === 'rect' || tool === 'arrow') {
      snapshotRef.current = ctx.getImageData(0, 0, canvas.width, canvas.height);
      return;
    }

    if (tool === 'eraser') {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    ctx.fillStyle = inkColor;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 1.8, 0, Math.PI * 2);
    ctx.fill();
  };

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const pt = getLocalPt(e);

    if (tool === 'pen' && lastPtRef.current) {
      ctx.strokeStyle = inkColor;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
      lastPtRef.current = pt;
      return;
    }

    if (tool === 'eraser' && lastPtRef.current) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.lineWidth = 24;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
      ctx.restore();
      lastPtRef.current = pt;
      return;
    }

    if ((tool === 'rect' || tool === 'arrow') && snapshotRef.current && startPtRef.current) {
      ctx.putImageData(snapshotRef.current, 0, 0);
      ctx.strokeStyle = inkColor;
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (tool === 'rect') {
        const x = Math.min(startPtRef.current.x, pt.x);
        const y = Math.min(startPtRef.current.y, pt.y);
        const w = Math.abs(pt.x - startPtRef.current.x);
        const h = Math.abs(pt.y - startPtRef.current.y);
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, 8);
        ctx.stroke();
      } else {
        drawArrow(ctx, startPtRef.current, pt);
      }
    }
  };

  const onUp = () => {
    drawingRef.current = false;
    startPtRef.current = null;
    lastPtRef.current = null;
    snapshotRef.current = null;
  };

  const clearPad = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    }
    setHasDrawn(false);
  };

  const padBackgroundStyle: React.CSSProperties =
    padBg === 'grid'
      ? {
          backgroundImage:
            'linear-gradient(to right, rgba(30,41,59,0.7) 1px, transparent 1px), linear-gradient(to bottom, rgba(30,41,59,0.7) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }
      : {
          backgroundImage: 'radial-gradient(rgba(71,85,105,0.65) 1.1px, transparent 1.1px)',
          backgroundSize: '20px 20px',
        };

  return (
    <div style={sketchCardStyle}>
      <div style={sketchHeaderStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            type="button"
            className="sc-tool-btn"
            data-active={tool === 'pen' ? 'true' : 'false'}
            onClick={() => setTool('pen')}
            aria-label="Pen tool"
            title="Pen"
          >
            <PenSvg />
          </button>
          <button
            type="button"
            className="sc-tool-btn"
            data-active={tool === 'rect' ? 'true' : 'false'}
            onClick={() => setTool('rect')}
            aria-label="Rectangle tool"
            title="Rectangle"
          >
            <RectSvg />
          </button>
          <button
            type="button"
            className="sc-tool-btn"
            data-active={tool === 'arrow' ? 'true' : 'false'}
            onClick={() => setTool('arrow')}
            aria-label="Arrow tool"
            title="Arrow"
          >
            <ArrowSvg />
          </button>
          <button
            type="button"
            className="sc-tool-btn"
            data-active={tool === 'eraser' ? 'true' : 'false'}
            onClick={() => setTool('eraser')}
            aria-label="Eraser tool"
            title="Eraser"
          >
            <EraserSvg />
          </button>

          <span style={toolbarDividerStyle} />

          <button
            type="button"
            className="sc-tool-btn"
            data-active={padBg === 'dots' ? 'true' : 'false'}
            onClick={() => setPadBg('dots')}
            aria-label="Dots background"
            title="Dots"
          >
            <BgSvg bg="dots" />
          </button>
          <button
            type="button"
            className="sc-tool-btn"
            data-active={padBg === 'grid' ? 'true' : 'false'}
            onClick={() => setPadBg('grid')}
            aria-label="Grid background"
            title="Grid"
          >
            <BgSvg bg="grid" />
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            {PAD_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setInkColor(c);
                  if (tool === 'eraser') setTool('pen');
                }}
                aria-label={`Color ${c}`}
                style={{
                  width: 15,
                  height: 15,
                  borderRadius: '50%',
                  background: c,
                  padding: 0,
                  cursor: 'pointer',
                  border: inkColor === c && tool !== 'eraser' ? '2px solid #fff' : '2px solid transparent',
                }}
              />
            ))}
          </div>
          <button type="button" onClick={clearPad} className="sc-btn" style={sketchClearBtnStyle}>
            Clear
          </button>
        </div>
      </div>

      <div style={{ position: 'relative', width: '100%', height: 190, ...padBackgroundStyle }}>
        <canvas
          ref={canvasRef}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          style={{
            width: '100%',
            height: '100%',
            display: 'block',
            cursor: tool === 'eraser' ? 'cell' : 'crosshair',
            touchAction: 'none',
          }}
        />
        {!hasDrawn && (
          <div style={sketchHintStyle}>
            Try sketching a box, arrow, or quick note right here
          </div>
        )}
      </div>
    </div>
  );
}

function ShieldIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

const pageStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 80,
  overflowY: 'auto',
  background: '#06090f',
  color: '#f8fafc',
};

const dotLayerStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  pointerEvents: 'none',
  backgroundImage: 'radial-gradient(#1e293b 1px, transparent 1px)',
  backgroundSize: '26px 26px',
  opacity: 0.45,
};

const glowTopStyle: React.CSSProperties = {
  position: 'fixed',
  top: -220,
  left: '35%',
  width: 680,
  height: 520,
  borderRadius: '50%',
  background: 'radial-gradient(circle, rgba(56,189,248,0.16), transparent 68%)',
  pointerEvents: 'none',
};

const glowRightStyle: React.CSSProperties = {
  position: 'fixed',
  bottom: -240,
  right: -120,
  width: 560,
  height: 520,
  borderRadius: '50%',
  background: 'radial-gradient(circle, rgba(52,211,153,0.1), transparent 68%)',
  pointerEvents: 'none',
};

const navInnerStyle: React.CSSProperties = {
  maxWidth: 1080,
  margin: '0 auto',
  padding: '12px 24px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 16,
};

const navBrandStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  textDecoration: 'none',
  flexShrink: 0,
};

const navLogoWrapStyle: React.CSSProperties = {
  width: 112,
  height: 30,
  overflow: 'hidden',
  display: 'flex',
  alignItems: 'center',
};

const logoImgStyle: React.CSSProperties = {
  width: '100%',
  height: '100%',
  objectFit: 'cover',
  objectPosition: 'center',
  display: 'block',
  filter: 'invert(1)',
  mixBlendMode: 'screen',
};

const navLinksStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 20,
  flexWrap: 'wrap',
};

const navLinkStyle: React.CSSProperties = {
  color: '#94a3b8',
  textDecoration: 'none',
  fontSize: 13,
  fontWeight: 500,
};

const navActionsStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexShrink: 0,
};

const navGhostBtnStyle: React.CSSProperties = {
  background: 'transparent',
  color: '#cbd5e1',
  border: '1px solid transparent',
  borderRadius: 9,
  padding: '7px 12px',
  fontSize: 13,
  fontWeight: 500,
  cursor: 'pointer',
};

const navPrimaryBtnStyle: React.CSSProperties = {
  background: '#0284c7',
  color: '#fff',
  border: '1px solid #38bdf8',
  borderRadius: 9,
  padding: '7px 14px',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
};

const contentStyle: React.CSSProperties = {
  position: 'relative',
  maxWidth: 1080,
  margin: '0 auto',
  padding: '44px 24px 56px',
  display: 'flex',
  flexDirection: 'column',
  gap: 56,
};

const heroSectionStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
  alignItems: 'center',
  gap: 36,
};

const heroCopyStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: 16,
};

const eyebrowBadgeStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 8,
  padding: '5px 11px',
  borderRadius: 999,
  border: '1px solid rgba(56, 189, 248, 0.35)',
  background: 'rgba(56, 189, 248, 0.08)',
  color: '#7dd3fc',
  fontSize: 11.5,
  fontWeight: 500,
};

const eyebrowDotStyle: React.CSSProperties = {
  width: 6,
  height: 6,
  borderRadius: '50%',
  background: '#34d399',
  boxShadow: '0 0 8px #34d399',
};

const heroTitleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 'clamp(32px, 4.6vw, 50px)',
  lineHeight: 1.08,
  letterSpacing: -1.1,
  color: '#f8fafc',
};

const heroAccentStyle: React.CSSProperties = {
  background: 'linear-gradient(90deg, #38bdf8, #34d399)',
  WebkitBackgroundClip: 'text',
  WebkitTextFillColor: 'transparent',
};

const heroSubtitleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 15.5,
  lineHeight: 1.62,
  color: '#94a3b8',
  maxWidth: 500,
};

const ctaRowStyle: React.CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 10,
  marginTop: 4,
};

const primaryBtnStyle: React.CSSProperties = {
  background: 'linear-gradient(135deg, #0284c7, #0369a1)',
  color: '#fff',
  border: '1px solid #38bdf8',
  borderRadius: 10,
  padding: '11px 22px',
  fontSize: 14,
  fontWeight: 600,
  cursor: 'pointer',
  boxShadow: '0 10px 26px rgba(2, 132, 199, 0.3)',
};

const secondaryBtnStyle: React.CSSProperties = {
  background: '#1e293b',
  color: '#f8fafc',
  border: '1px solid #334155',
  borderRadius: 10,
  padding: '11px 20px',
  fontSize: 14,
  fontWeight: 500,
  cursor: 'pointer',
};

const ghostBtnStyle: React.CSSProperties = {
  background: 'rgba(15,23,42,0.55)',
  color: '#cbd5e1',
  border: '1px solid #1e293b',
  borderRadius: 10,
  padding: '11px 16px',
  fontSize: 13.5,
  fontWeight: 500,
  cursor: 'pointer',
};

const skipLinkStyle: React.CSSProperties = {
  background: 'none',
  border: 'none',
  padding: 0,
  color: '#7dd3fc',
  fontSize: 12.5,
  fontWeight: 500,
  cursor: 'pointer',
};

const diagramShellStyle: React.CSSProperties = {
  position: 'relative',
  padding: 18,
  borderRadius: 20,
  background: 'rgba(15, 23, 42, 0.65)',
  border: '1px solid rgba(148, 163, 184, 0.16)',
  boxShadow: '0 24px 60px rgba(0, 0, 0, 0.45)',
  overflow: 'hidden',
};

const diagramGlowStyle: React.CSSProperties = {
  position: 'absolute',
  inset: 0,
  background: 'radial-gradient(circle at 60% 30%, rgba(56,189,248,0.14), transparent 60%)',
  pointerEvents: 'none',
};

const sectionHeaderCompactStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'baseline',
  justifyContent: 'space-between',
  gap: 12,
  flexWrap: 'wrap',
};

const sectionBlockStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 20,
};

const sectionHeadingWrapStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
};

const sectionEyebrowStyle: React.CSSProperties = {
  fontSize: 11.5,
  fontWeight: 700,
  letterSpacing: 1,
  textTransform: 'uppercase',
  color: '#38bdf8',
};

const sectionTitleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 'clamp(22px, 3vw, 30px)',
  letterSpacing: -0.5,
  color: '#f8fafc',
};

const stepsGridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
  gap: 14,
};

const stepCardStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  padding: 20,
  borderRadius: 15,
  background: 'rgba(15, 23, 42, 0.72)',
  border: '1px solid #1e293b',
};

const stepNumberStyle: React.CSSProperties = {
  fontSize: 12,
  fontWeight: 700,
  color: '#7dd3fc',
  letterSpacing: 1.2,
  padding: '3px 8px',
  borderRadius: 6,
  background: 'rgba(56, 189, 248, 0.12)',
  border: '1px solid rgba(56, 189, 248, 0.28)',
  alignSelf: 'flex-start',
};

const bentoCardStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  padding: 20,
  borderRadius: 16,
  background: 'rgba(15, 23, 42, 0.72)',
  border: '1px solid rgba(148, 163, 184, 0.14)',
  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.03)',
};

const bentoBadgeRowStyle: React.CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 6,
  marginTop: 'auto',
  paddingTop: 4,
};

const miniTagStyle: React.CSSProperties = {
  padding: '3px 9px',
  borderRadius: 999,
  background: 'rgba(56, 189, 248, 0.1)',
  border: '1px solid rgba(56, 189, 248, 0.25)',
  color: '#bae6fd',
  fontSize: 11,
  fontWeight: 500,
};

const iconWrapStyle: React.CSSProperties = {
  width: 34,
  height: 34,
  borderRadius: 10,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'rgba(56, 189, 248, 0.12)',
  border: '1px solid rgba(56, 189, 248, 0.28)',
  color: '#7dd3fc',
};

const cardTitleStyle: React.CSSProperties = {
  fontSize: 15,
  fontWeight: 600,
  color: '#f8fafc',
};

const cardBodyStyle: React.CSSProperties = {
  fontSize: 13,
  color: '#94a3b8',
  lineHeight: 1.55,
};

const sketchCardStyle: React.CSSProperties = {
  borderRadius: 16,
  background: 'rgba(11, 18, 32, 0.9)',
  border: '1px solid rgba(148, 163, 184, 0.18)',
  overflow: 'hidden',
  boxShadow: '0 18px 44px rgba(0, 0, 0, 0.4)',
};

const sketchHeaderStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: 8,
  padding: '8px 12px',
  borderBottom: '1px solid #1e293b',
  background: 'rgba(15, 23, 42, 0.72)',
};

const toolbarDividerStyle: React.CSSProperties = {
  width: 1,
  height: 18,
  background: 'rgba(148, 163, 184, 0.2)',
  margin: '0 4px',
};

const sketchClearBtnStyle: React.CSSProperties = {
  padding: '4px 10px',
  borderRadius: 7,
  border: '1px solid #334155',
  background: '#1e293b',
  color: '#cbd5e1',
  fontSize: 11.5,
  fontWeight: 500,
  cursor: 'pointer',
};

const sketchHintStyle: React.CSSProperties = {
  position: 'absolute',
  inset: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  pointerEvents: 'none',
  fontSize: 13,
  color: '#64748b',
  padding: 16,
  textAlign: 'center',
};

const shortcutsStripStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: 12,
  padding: '14px 18px',
  borderRadius: 14,
  background: 'rgba(15, 23, 42, 0.6)',
  border: '1px solid #1e293b',
};

const shortcutsListStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: 8,
};

const shortcutChipStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 5,
  fontSize: 11.5,
  color: '#94a3b8',
};

const kbdStyle: React.CSSProperties = {
  padding: '2px 6px',
  borderRadius: 5,
  background: '#0b1220',
  border: '1px solid #334155',
  color: '#e2e8f0',
  fontSize: 10.5,
  fontWeight: 600,
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
};

const bottomCtaCardStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: 20,
  padding: '28px 28px',
  borderRadius: 20,
  background: 'linear-gradient(135deg, rgba(2,132,199,0.16), rgba(15,23,42,0.9))',
  border: '1px solid rgba(56, 189, 248, 0.28)',
};

const footerStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: 10,
  paddingTop: 18,
  borderTop: '1px solid rgba(148, 163, 184, 0.12)',
  fontSize: 12,
  color: '#64748b',
};
