import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_CURSOR_GLIDE_MS,
  DEFAULT_PHONE_SMOOTHNESS,
  DEFAULT_WRITING_WINDOW_RATIO,
  type BackgroundType,
  type PaperTheme,
} from '@scripta/shared';
import {
  changePasswordApi,
  fetchSessionsApi,
  logoutOthersApi,
  revokeSessionApi,
  updateProfileApi,
  type AuthUser,
  type SessionInfo,
} from './api';
import type { AppSettings } from './settings';
import { BgSvg, DownloadSvg, HelpSvg, PenSvg, SettingsSvg } from './icons';

export type SettingsTab = 'appearance' | 'input' | 'account' | 'data';

export interface SettingsModalProps {
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
  onReset: () => void;
  onClose: () => void;
  initialTab?: SettingsTab;
  authUser?: AuthUser | null;
  onUserChange?: (user: AuthUser) => void;
  onSignOut?: () => void;
  onOpenAuth?: (mode: 'login' | 'register') => void;
  onExportBackup?: () => void;
  onOpenHelp?: () => void;
  onStartTour?: () => void;
  workspaceStats?: { notebooks: number; pages: number; elements: number } | null;
}

const ASSIST_PRESETS = [
  { label: 'Off', value: 0 },
  { label: 'Light', value: 20 },
  { label: 'Balanced', value: 35 },
  { label: 'Strong', value: 65 },
  { label: 'Max', value: 100 },
];

const GLIDE_PRESETS = [
  { label: 'Off', value: 0 },
  { label: 'Snappy', value: 20 },
  { label: 'Balanced', value: 38 },
  { label: 'Smooth', value: 70 },
];

const RATIO_PRESETS = [
  { label: 'Small', value: 0.25 },
  { label: 'Compact', value: 0.35 },
  { label: 'Medium', value: 0.45 },
  { label: 'Large', value: 0.65 },
  { label: 'Wide', value: 0.85 },
];

const BG_OPTIONS: { value: BackgroundType; label: string }[] = [
  { value: 'dots', label: 'Dots' },
  { value: 'grid', label: 'Grid' },
  { value: 'lined', label: 'Lined' },
  { value: 'plain', label: 'Plain' },
];

const TABS: { id: SettingsTab; label: string; icon: React.ReactNode }[] = [
  { id: 'appearance', label: 'Appearance', icon: <PaletteIcon /> },
  { id: 'input', label: 'Input & feel', icon: <PenSvg /> },
  { id: 'account', label: 'Account', icon: <UserIcon /> },
  { id: 'data', label: 'Data & help', icon: <DatabaseIcon /> },
];

export function SettingsModal({
  settings,
  onChange,
  onReset,
  onClose,
  initialTab = 'appearance',
  authUser = null,
  onUserChange,
  onSignOut,
  onOpenAuth,
  onExportBackup,
  onOpenHelp,
  onStartTour,
  workspaceStats = null,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      onClick={onClose}
      style={overlayStyle}
      role="dialog"
      aria-modal="true"
      aria-labelledby="scripta-settings-title"
    >
      <div onClick={(e) => e.stopPropagation()} style={dialogStyle}>
        <div style={headerStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={iconBadgeStyle}>
              <SettingsSvg />
            </span>
            <div>
              <h3 id="scripta-settings-title" style={{ margin: 0, fontSize: 16.5, color: '#f8fafc' }}>
                Settings
              </h3>
              <span style={{ fontSize: 11.5, color: '#64748b' }}>
                Customize your canvas, stylus feel, and account
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="sc-btn"
            style={closeBtnStyle}
          >
            ×
          </button>
        </div>

        <div className="sc-settings-layout">
          <nav className="sc-settings-nav" aria-label="Settings sections">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                data-active={activeTab === tab.id ? 'true' : 'false'}
                onClick={() => setActiveTab(tab.id)}
                className="sc-btn"
                style={navBtnStyle(activeTab === tab.id)}
              >
                <span style={navIconWrapStyle}>{tab.icon}</span>
                <span>{tab.label}</span>
              </button>
            ))}
          </nav>

          <div style={paneStyle}>
            {activeTab === 'appearance' && (
              <AppearanceTab settings={settings} onChange={onChange} />
            )}
            {activeTab === 'input' && (
              <InputTab settings={settings} onChange={onChange} />
            )}
            {activeTab === 'account' && (
              <AccountTab
                authUser={authUser}
                onUserChange={onUserChange}
                onSignOut={onSignOut}
                onOpenAuth={onOpenAuth}
                onClose={onClose}
              />
            )}
            {activeTab === 'data' && (
              <DataTab
                workspaceStats={workspaceStats}
                onExportBackup={onExportBackup}
                onOpenHelp={onOpenHelp}
                onStartTour={onStartTour}
                onReset={onReset}
              />
            )}
          </div>
        </div>

        <div style={footerStyle}>
          <span style={{ fontSize: 11.5, color: '#64748b' }}>
            Changes apply immediately{authUser ? ' and sync to your account.' : '.'}
          </span>
          <button type="button" onClick={onClose} className="sc-btn" style={primaryBtnStyle}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

function AppearanceTab({
  settings,
  onChange,
}: {
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
}) {
  const setTheme = (paperTheme: PaperTheme) => onChange({ ...settings, paperTheme });
  const setBg = (defaultBgType: BackgroundType) => onChange({ ...settings, defaultBgType });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <section style={sectionStyle}>
        <div>
          <div style={labelStyle}>Canvas theme</div>
          <div style={hintStyle}>Choose between a low-glare obsidian workspace or warm light paper.</div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
          <ThemeCard
            active={settings.paperTheme === 'dark'}
            title="Dark Obsidian"
            subtitle="Easy on the eyes in dim rooms"
            bg="#0b1120"
            dot="#334155"
            ink="#38bdf8"
            onClick={() => setTheme('dark')}
          />
          <ThemeCard
            active={settings.paperTheme === 'light'}
            title="Warm Light Paper"
            subtitle="Crisp daylight notebook feel"
            bg="#f8f5ee"
            dot="#d6cfc2"
            ink="#0284c7"
            onClick={() => setTheme('light')}
          />
        </div>
      </section>

      <section style={sectionStyle}>
        <div>
          <div style={labelStyle}>Default page background</div>
          <div style={hintStyle}>Used as the starting pattern for new or blank pages.</div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
          {BG_OPTIONS.map((opt) => {
            const active = settings.defaultBgType === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setBg(opt.value)}
                className="sc-btn"
                style={bgPickerBtnStyle(active)}
              >
                <BgSvg bg={opt.value} />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section style={{ ...sectionStyle, gap: 12 }}>
        <label style={toggleRowStyle}>
          <input
            type="checkbox"
            checked={settings.snapToGuides}
            onChange={(e) => onChange({ ...settings, snapToGuides: e.target.checked })}
            style={checkboxStyle}
          />
          <span>
            <span style={labelStyle}>Snap to alignment guides</span>
            <span style={hintStyle}>
              Automatically align dragged shapes to nearby centers and edges. Hold Alt/Cmd to bypass.
            </span>
          </span>
        </label>

        <div style={dividerStyle} />

        <label style={toggleRowStyle}>
          <input
            type="checkbox"
            checked={settings.showTutorialOnStart}
            onChange={(e) => onChange({ ...settings, showTutorialOnStart: e.target.checked })}
            style={checkboxStyle}
          />
          <span>
            <span style={labelStyle}>Show tutorial on startup</span>
            <span style={hintStyle}>You can always replay the walkthrough from Help or Data & help.</span>
          </span>
        </label>
      </section>
    </div>
  );
}

function ThemeCard({
  active,
  title,
  subtitle,
  bg,
  dot,
  ink,
  onClick,
}: {
  active: boolean;
  title: string;
  subtitle: string;
  bg: string;
  dot: string;
  ink: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="sc-btn"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        padding: 10,
        borderRadius: 12,
        textAlign: 'left',
        cursor: 'pointer',
        background: active ? 'rgba(2, 132, 199, 0.14)' : 'rgba(15, 23, 42, 0.55)',
        border: `1.5px solid ${active ? '#38bdf8' : '#1e293b'}`,
      }}
    >
      <div
        style={{
          height: 54,
          borderRadius: 8,
          backgroundColor: bg,
          backgroundImage: `radial-gradient(${dot} 1px, transparent 1px)`,
          backgroundSize: '12px 12px',
          border: '1px solid rgba(148,163,184,0.2)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
        <svg width="88" height="32" viewBox="0 0 88 32" fill="none">
          <path
            d="M8 22 C 22 6, 36 28, 52 12 C 62 2, 72 20, 80 14"
            stroke={ink}
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <rect x="54" y="18" width="22" height="10" rx="3" stroke={ink} strokeWidth="1.5" opacity="0.65" />
        </svg>
      </div>
      <div>
        <div style={{ fontSize: 12.5, fontWeight: 600, color: '#f8fafc' }}>{title}</div>
        <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>{subtitle}</div>
      </div>
    </button>
  );
}

function InputTab({
  settings,
  onChange,
}: {
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
}) {
  const setSmoothness = (value: number) => onChange({ ...settings, phoneSmoothness: value });
  const setGlide = (value: number) => onChange({ ...settings, cursorGlideMs: value });
  const setRatio = (value: number) => onChange({ ...settings, writingWindowRatio: value });

  const smoothedPath = useMemo(() => {
    const t = Math.max(0, Math.min(1, settings.phoneSmoothness / 100));
    const jitter = (1 - t) * 7.5;
    const pts = [
      [10, 28],
      [28, 22 - jitter * 0.9],
      [46, 16 + jitter * 0.8],
      [64, 13 - jitter * 0.7],
      [82, 20 + jitter * 0.9],
      [100, 28 - jitter * 0.8],
      [118, 24 + jitter * 0.7],
      [136, 15 - jitter * 0.6],
      [154, 19 + jitter * 0.5],
      [172, 26 - jitter * 0.6],
      [190, 20],
    ];
    let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      const mx = (prev[0] + curr[0]) / 2;
      const my = (prev[1] + curr[1]) / 2;
      d += ` Q ${prev[0].toFixed(1)} ${prev[1].toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
    }
    const last = pts[pts.length - 1];
    d += ` L ${last[0].toFixed(1)} ${last[1].toFixed(1)}`;
    return d;
  }, [settings.phoneSmoothness]);

  const ratioPct = Math.round(settings.writingWindowRatio * 100);
  const winW = 148 * settings.writingWindowRatio;
  const winH = 82 * settings.writingWindowRatio;
  const winX = (148 - winW) / 2;
  const winY = (82 - winH) / 2;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <section style={sectionStyle}>
        <div style={rowBetweenStyle}>
          <div>
            <div style={labelStyle}>Handwriting assistance</div>
            <div style={hintStyle}>
              Gently stabilizes touch jitter and neatens completed strokes while keeping corners crisp.
            </div>
          </div>
          <span style={valueBadgeStyle}>{settings.phoneSmoothness}%</span>
        </div>

        <div style={previewBoxStyle}>
          <svg width="100%" height="44" viewBox="0 0 200 44" preserveAspectRatio="xMidYMid meet">
            <line x1="8" y1="22" x2="192" y2="22" stroke="#1e293b" strokeDasharray="3 4" />
            <path
              d="M 10 28 L 28 15 L 46 22 L 64 8 L 82 27 L 100 22 L 118 29 L 136 10 L 154 23 L 172 21 L 190 20"
              fill="none"
              stroke="#475569"
              strokeWidth="1.2"
              strokeDasharray="2 3"
              opacity="0.65"
            />
            <path
              d={smoothedPath}
              fill="none"
              stroke="#38bdf8"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: '#64748b' }}>
            <span>Dashed: raw touch</span>
            <span style={{ color: '#7dd3fc' }}>Blue: output curve</span>
          </div>
        </div>

        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={settings.phoneSmoothness}
          onChange={(e) => setSmoothness(Number(e.target.value))}
          style={sliderStyle}
          aria-label="Handwriting assistance"
        />
        <div style={presetRowStyle}>
          {ASSIST_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => setSmoothness(p.value)}
              style={pillStyle(settings.phoneSmoothness === p.value)}
            >
              {p.label}
            </button>
          ))}
          <span style={defaultHintStyle}>Default {DEFAULT_PHONE_SMOOTHNESS}%</span>
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={rowBetweenStyle}>
          <div>
            <div style={labelStyle}>Cursor glide</div>
            <div style={hintStyle}>
              How smoothly the on-screen cursor follows your phone. 0 ms = instant tracking.
            </div>
          </div>
          <span style={valueBadgeStyle}>{settings.cursorGlideMs} ms</span>
        </div>
        <input
          type="range"
          min={0}
          max={120}
          step={2}
          value={settings.cursorGlideMs}
          onChange={(e) => setGlide(Number(e.target.value))}
          style={sliderStyle}
          aria-label="Cursor glide"
        />
        <div style={presetRowStyle}>
          {GLIDE_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => setGlide(p.value)}
              style={pillStyle(settings.cursorGlideMs === p.value)}
            >
              {p.label}
            </button>
          ))}
          <span style={defaultHintStyle}>Default {DEFAULT_CURSOR_GLIDE_MS} ms</span>
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={rowBetweenStyle}>
          <div>
            <div style={labelStyle}>Writing window ratio</div>
            <div style={hintStyle}>
              How much of the laptop canvas your phone screen maps to. Smaller ratios give finer handwriting.
            </div>
          </div>
          <span style={valueBadgeStyle}>{ratioPct}%</span>
        </div>

        <div style={{ ...previewBoxStyle, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '10px 12px' }}>
          <svg width="200" height="96" viewBox="0 0 200 96">
            <rect x="24" y="4" width="152" height="84" rx="6" fill="#0f172a" stroke="#334155" strokeWidth="1.5" />
            <rect
              x={26 + winX}
              y={5 + winY}
              width={winW}
              height={winH}
              rx="4"
              fill="rgba(56,189,248,0.14)"
              stroke="#38bdf8"
              strokeWidth="1.6"
              strokeDasharray="4 2"
            />
            <text
              x="100"
              y="50"
              textAnchor="middle"
              fill="#7dd3fc"
              fontSize="10"
              fontWeight="600"
              fontFamily="system-ui, sans-serif"
            >
              {ratioPct}%
            </text>
            <rect x="10" y="90" width="180" height="4" rx="2" fill="#334155" />
          </svg>
        </div>

        <input
          type="range"
          min={20}
          max={90}
          step={5}
          value={ratioPct}
          onChange={(e) => setRatio(Number(e.target.value) / 100)}
          style={sliderStyle}
          aria-label="Writing window ratio"
        />
        <div style={presetRowStyle}>
          {RATIO_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => setRatio(p.value)}
              style={pillStyle(Math.abs(settings.writingWindowRatio - p.value) < 0.01)}
            >
              {p.label}
            </button>
          ))}
          <span style={defaultHintStyle}>Default {Math.round(DEFAULT_WRITING_WINDOW_RATIO * 100)}%</span>
        </div>
      </section>
    </div>
  );
}

function formatUserAgent(ua: string): string {
  if (!ua) return 'Unknown device';
  let browser = 'Browser';
  if (/Edg\//.test(ua)) browser = 'Edge';
  else if (/Chrome\//.test(ua) && !/Edg\//.test(ua)) browser = 'Chrome';
  else if (/Firefox\//.test(ua)) browser = 'Firefox';
  else if (/Safari\//.test(ua) && !/Chrome\//.test(ua)) browser = 'Safari';

  let os = '';
  if (/Windows/.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/.test(ua)) os = 'macOS';
  else if (/Android/.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS';
  else if (/Linux/.test(ua)) os = 'Linux';

  return os ? `${browser} on ${os}` : browser;
}

function formatRelativeTime(ts: number): string {
  if (!ts) return 'Recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Active now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

function AccountTab({
  authUser,
  onUserChange,
  onSignOut,
  onOpenAuth,
  onClose,
}: {
  authUser: AuthUser | null;
  onUserChange?: (user: AuthUser) => void;
  onSignOut?: () => void;
  onOpenAuth?: (mode: 'login' | 'register') => void;
  onClose: () => void;
}) {
  const [nameInput, setNameInput] = useState(authUser?.name ?? '');
  const [savingName, setSavingName] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPw, setSavingPw] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [loggingOutOthers, setLoggingOutOthers] = useState(false);

  useEffect(() => {
    setNameInput(authUser?.name ?? '');
  }, [authUser?.name]);

  const loadSessions = useCallback(async () => {
    if (!authUser) return;
    setLoadingSessions(true);
    setSessionError(null);
    try {
      const list = await fetchSessionsApi();
      setSessions(list);
    } catch (err) {
      setSessionError(err instanceof Error ? err.message : 'Could not load sessions');
    } finally {
      setLoadingSessions(false);
    }
  }, [authUser]);

  useEffect(() => {
    if (authUser) {
      void loadSessions();
    }
  }, [authUser, loadSessions]);

  if (!authUser) {
    return (
      <section style={{ ...sectionStyle, alignItems: 'center', textAlign: 'center', padding: 28, gap: 12 }}>
        <span style={{ ...avatarCircleStyle, width: 48, height: 48, fontSize: 18 }}>
          <UserIcon />
        </span>
        <div style={{ fontSize: 15, fontWeight: 600, color: '#f8fafc' }}>Sign in to sync your workspace</div>
        <div style={{ fontSize: 12.5, color: '#94a3b8', maxWidth: 320, lineHeight: 1.5 }}>
          Create an account or sign in to keep your notebooks private and sync your preferences across devices.
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
          <button
            type="button"
            className="sc-btn"
            style={primaryBtnStyle}
            onClick={() => {
              onClose();
              onOpenAuth?.('login');
            }}
          >
            Sign in
          </button>
          <button
            type="button"
            className="sc-btn"
            style={secondaryBtnStyle}
            onClick={() => {
              onClose();
              onOpenAuth?.('register');
            }}
          >
            Create account
          </button>
        </div>
      </section>
    );
  }

  const initial = (authUser.name || authUser.email || 'U').trim().charAt(0).toUpperCase();

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setProfileMsg({ kind: 'err', text: 'Display name cannot be empty.' });
      return;
    }
    setSavingName(true);
    setProfileMsg(null);
    try {
      const res = await updateProfileApi({ name: trimmed });
      onUserChange?.(res.user);
      setProfileMsg({ kind: 'ok', text: 'Profile updated.' });
    } catch (err) {
      setProfileMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Update failed' });
    } finally {
      setSavingName(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      setPwMsg({ kind: 'err', text: 'Enter your current password.' });
      return;
    }
    if (newPassword.length < 8) {
      setPwMsg({ kind: 'err', text: 'New password must be at least 8 characters.' });
      return;
    }
    setSavingPw(true);
    setPwMsg(null);
    try {
      await changePasswordApi({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setPwMsg({ kind: 'ok', text: 'Password updated. Other devices have been signed out.' });
      void loadSessions();
    } catch (err) {
      setPwMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to change password' });
    } finally {
      setSavingPw(false);
    }
  };

  const handleRevokeSession = async (id: string) => {
    setRevokingId(id);
    setSessionError(null);
    try {
      await revokeSessionApi(id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
    } catch (err) {
      setSessionError(err instanceof Error ? err.message : 'Could not revoke session');
    } finally {
      setRevokingId(null);
    }
  };

  const handleLogoutOthers = async () => {
    setLoggingOutOthers(true);
    setSessionError(null);
    try {
      await logoutOthersApi();
      await loadSessions();
    } catch (err) {
      setSessionError(err instanceof Error ? err.message : 'Could not sign out other devices');
    } finally {
      setLoggingOutOthers(false);
    }
  };

  const hasOtherSessions = sessions.some((s) => !s.current);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <section style={sectionStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={avatarCircleStyle}>{initial}</div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: '#f8fafc', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {authUser.name}
            </div>
            <div style={{ fontSize: 12, color: '#94a3b8', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {authUser.email}
            </div>
          </div>
          {onSignOut && (
            <button type="button" onClick={onSignOut} className="sc-btn" style={dangerBtnStyle}>
              Sign out
            </button>
          )}
        </div>

        <form onSubmit={handleSaveName} style={{ display: 'flex', gap: 8, marginTop: 4 }}>
          <input
            type="text"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder="Display name"
            aria-label="Display name"
            style={inputStyle}
          />
          <button type="submit" disabled={savingName} className="sc-btn" style={secondaryBtnStyle}>
            {savingName ? 'Saving…' : 'Save'}
          </button>
        </form>
        {profileMsg && <span style={statusTextStyle(profileMsg.kind)}>{profileMsg.text}</span>}
      </section>

      <section style={sectionStyle}>
        <div>
          <div style={labelStyle}>Change password</div>
          <div style={hintStyle}>Updating your password will sign out all other active devices.</div>
        </div>
        <form onSubmit={handleChangePassword} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
            <input
              type="password"
              autoComplete="current-password"
              placeholder="Current password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              style={inputStyle}
            />
            <input
              type="password"
              autoComplete="new-password"
              placeholder="New password (8+ chars)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              style={inputStyle}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 11.5 }}>{pwMsg && <span style={statusTextStyle(pwMsg.kind)}>{pwMsg.text}</span>}</span>
            <button type="submit" disabled={savingPw} className="sc-btn" style={secondaryBtnStyle}>
              {savingPw ? 'Updating…' : 'Update password'}
            </button>
          </div>
        </form>
      </section>

      <section style={sectionStyle}>
        <div style={rowBetweenStyle}>
          <div>
            <div style={labelStyle}>Active sessions</div>
            <div style={hintStyle}>Devices currently signed in to your account.</div>
          </div>
          {hasOtherSessions && (
            <button
              type="button"
              onClick={handleLogoutOthers}
              disabled={loggingOutOthers}
              className="sc-btn"
              style={miniSecondaryBtnStyle}
            >
              {loggingOutOthers ? 'Signing out…' : 'Sign out other devices'}
            </button>
          )}
        </div>

        {sessionError && <span style={statusTextStyle('err')}>{sessionError}</span>}
        {loadingSessions ? (
          <div style={{ fontSize: 12, color: '#64748b' }}>Loading sessions…</div>
        ) : sessions.length === 0 ? (
          <div style={{ fontSize: 12, color: '#64748b' }}>No active sessions reported.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {sessions.map((s) => (
              <div key={s.id} style={sessionRowStyle}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 12.5, fontWeight: 600, color: '#e2e8f0' }}>
                      {formatUserAgent(s.userAgent)}
                    </span>
                    {s.current && <span style={thisDeviceBadgeStyle}>This device</span>}
                  </div>
                  <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                    Last seen {formatRelativeTime(s.lastSeenAt)}
                  </div>
                </div>
                {!s.current && (
                  <button
                    type="button"
                    disabled={revokingId === s.id}
                    onClick={() => handleRevokeSession(s.id)}
                    className="sc-btn"
                    style={miniDangerBtnStyle}
                  >
                    {revokingId === s.id ? 'Revoking…' : 'Revoke'}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function DataTab({
  workspaceStats,
  onExportBackup,
  onOpenHelp,
  onStartTour,
  onReset,
}: {
  workspaceStats: { notebooks: number; pages: number; elements: number } | null;
  onExportBackup?: () => void;
  onOpenHelp?: () => void;
  onStartTour?: () => void;
  onReset: () => void;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {workspaceStats && (
        <section style={sectionStyle}>
          <div style={labelStyle}>Workspace overview</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
            <StatPill label="Notebooks" value={workspaceStats.notebooks} />
            <StatPill label="Pages" value={workspaceStats.pages} />
            <StatPill label="Elements" value={workspaceStats.elements} />
          </div>
        </section>
      )}

      <section style={sectionStyle}>
        <div style={labelStyle}>Backup & assistance</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {onExportBackup && (
            <ActionRow
              icon={<DownloadSvg />}
              title="Export backup JSON"
              subtitle="Download all your notebooks, pages, and drawings."
              buttonLabel="Export"
              onClick={onExportBackup}
            />
          )}
          {onOpenHelp && (
            <ActionRow
              icon={<HelpSvg />}
              title="Help & shortcuts"
              subtitle="View keyboard shortcuts and drawing tips."
              buttonLabel="Open help"
              onClick={onOpenHelp}
            />
          )}
          {onStartTour && (
            <ActionRow
              icon={<PenSvg />}
              title="Replay tour"
              subtitle="Walk through Scripta's core tools and phone pairing."
              buttonLabel="Start tour"
              onClick={onStartTour}
            />
          )}
        </div>
      </section>

      <section style={sectionStyle}>
        <div style={rowBetweenStyle}>
          <div>
            <div style={labelStyle}>Reset preferences</div>
            <div style={hintStyle}>Restore appearance, input smoothing, and writing window ratio to defaults.</div>
          </div>
          <button type="button" onClick={onReset} className="sc-btn" style={secondaryBtnStyle}>
            Reset to defaults
          </button>
        </div>
      </section>
    </div>
  );
}

function StatPill({ label, value }: { label: string; value: number }) {
  return (
    <div
      style={{
        padding: '10px 12px',
        borderRadius: 10,
        background: 'rgba(15, 23, 42, 0.72)',
        border: '1px solid #1e293b',
      }}
    >
      <div style={{ fontSize: 18, fontWeight: 700, color: '#f8fafc', lineHeight: 1.1 }}>
        {value.toLocaleString()}
      </div>
      <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 3 }}>{label}</div>
    </div>
  );
}

function ActionRow({
  icon,
  title,
  subtitle,
  buttonLabel,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  buttonLabel: string;
  onClick: () => void;
}) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: '9px 10px',
        borderRadius: 10,
        background: 'rgba(15, 23, 42, 0.55)',
        border: '1px solid #1e293b',
      }}
    >
      <span style={{ color: '#7dd3fc', display: 'inline-flex', flexShrink: 0 }}>{icon}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 12.5, fontWeight: 600, color: '#f8fafc' }}>{title}</div>
        <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 1 }}>{subtitle}</div>
      </div>
      <button type="button" onClick={onClick} className="sc-btn" style={miniSecondaryBtnStyle}>
        {buttonLabel}
      </button>
    </div>
  );
}

function PaletteIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="13.5" cy="6.5" r="0.5" fill="currentColor" />
      <circle cx="17.5" cy="10.5" r="0.5" fill="currentColor" />
      <circle cx="8.5" cy="7.5" r="0.5" fill="currentColor" />
      <circle cx="6.5" cy="12.5" r="0.5" fill="currentColor" />
      <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
    </svg>
  );
}

function UserIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  );
}

function DatabaseIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <ellipse cx="12" cy="5" rx="9" ry="3" />
      <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
      <path d="M3 12c0 1.66 4 3 9 3s9-1.34 9-3" />
    </svg>
  );
}

const overlayStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 75,
  background: 'rgba(2, 6, 23, 0.78)',
  backdropFilter: 'blur(8px)',
  WebkitBackdropFilter: 'blur(8px)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 16,
};

const dialogStyle: React.CSSProperties = {
  width: 740,
  maxWidth: '100%',
  maxHeight: 'min(86vh, 720px)',
  display: 'flex',
  flexDirection: 'column',
  background: '#0b1220',
  border: '1px solid rgba(148, 163, 184, 0.22)',
  borderRadius: 18,
  overflow: 'hidden',
  boxShadow: '0 24px 64px rgba(0, 0, 0, 0.6)',
};

const headerStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '14px 18px',
  borderBottom: '1px solid rgba(148, 163, 184, 0.14)',
  background: 'rgba(15, 23, 42, 0.55)',
};

const iconBadgeStyle: React.CSSProperties = {
  width: 34,
  height: 34,
  borderRadius: 10,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'rgba(56, 189, 248, 0.12)',
  border: '1px solid rgba(56, 189, 248, 0.3)',
  color: '#7dd3fc',
};

const closeBtnStyle: React.CSSProperties = {
  width: 30,
  height: 30,
  borderRadius: 8,
  background: 'transparent',
  border: '1px solid transparent',
  color: '#94a3b8',
  fontSize: 20,
  lineHeight: 1,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
};

function navBtnStyle(active: boolean): React.CSSProperties {
  return {
    display: 'flex',
    alignItems: 'center',
    gap: 9,
    padding: '9px 11px',
    borderRadius: 10,
    border: active ? '1px solid rgba(56, 189, 248, 0.4)' : '1px solid transparent',
    background: active ? 'rgba(2, 132, 199, 0.18)' : 'transparent',
    color: active ? '#e0f2fe' : '#94a3b8',
    fontSize: 13,
    fontWeight: active ? 600 : 500,
    cursor: 'pointer',
    textAlign: 'left',
    whiteSpace: 'nowrap',
  };
}

const navIconWrapStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
};

const paneStyle: React.CSSProperties = {
  padding: 18,
  overflowY: 'auto',
  minHeight: 0,
  flex: 1,
};

const sectionStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  padding: 14,
  borderRadius: 13,
  background: 'rgba(2, 6, 23, 0.45)',
  border: '1px solid #1e293b',
};

const rowBetweenStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: 12,
};

const labelStyle: React.CSSProperties = {
  fontSize: 13,
  fontWeight: 600,
  color: '#f8fafc',
};

const hintStyle: React.CSSProperties = {
  display: 'block',
  marginTop: 2,
  fontSize: 11.5,
  lineHeight: 1.45,
  color: '#94a3b8',
};

const valueBadgeStyle: React.CSSProperties = {
  flexShrink: 0,
  padding: '3px 8px',
  borderRadius: 6,
  background: 'rgba(56, 189, 248, 0.12)',
  border: '1px solid rgba(56, 189, 248, 0.3)',
  color: '#7dd3fc',
  fontSize: 11.5,
  fontWeight: 600,
};

const previewBoxStyle: React.CSSProperties = {
  padding: '8px 12px',
  borderRadius: 10,
  background: 'rgba(15, 23, 42, 0.72)',
  border: '1px solid #1e293b',
};

const sliderStyle: React.CSSProperties = {
  width: '100%',
  accentColor: '#38bdf8',
  cursor: 'pointer',
};

const presetRowStyle: React.CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 5,
};

const defaultHintStyle: React.CSSProperties = {
  marginLeft: 'auto',
  fontSize: 10.5,
  color: '#64748b',
};

function pillStyle(active: boolean): React.CSSProperties {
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

function bgPickerBtnStyle(active: boolean): React.CSSProperties {
  return {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    padding: '10px 6px',
    borderRadius: 10,
    background: active ? 'rgba(2, 132, 199, 0.2)' : 'rgba(15, 23, 42, 0.55)',
    border: `1px solid ${active ? '#38bdf8' : '#1e293b'}`,
    color: active ? '#e0f2fe' : '#cbd5e1',
    fontSize: 11.5,
    fontWeight: active ? 600 : 500,
    cursor: 'pointer',
  };
}

const toggleRowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: 10,
  cursor: 'pointer',
};

const checkboxStyle: React.CSSProperties = {
  accentColor: '#38bdf8',
  marginTop: 2,
  width: 15,
  height: 15,
  cursor: 'pointer',
  flexShrink: 0,
};

const dividerStyle: React.CSSProperties = {
  height: 1,
  background: 'rgba(148, 163, 184, 0.12)',
};

const avatarCircleStyle: React.CSSProperties = {
  width: 40,
  height: 40,
  borderRadius: '50%',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'linear-gradient(135deg, rgba(56,189,248,0.28), rgba(2,132,199,0.2))',
  border: '1px solid rgba(56, 189, 248, 0.45)',
  color: '#e0f2fe',
  fontSize: 15,
  fontWeight: 700,
  flexShrink: 0,
};

const inputStyle: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
  padding: '8px 11px',
  borderRadius: 9,
  background: 'rgba(15, 23, 42, 0.8)',
  border: '1px solid rgba(148, 163, 184, 0.22)',
  color: '#f8fafc',
  fontSize: 13,
  outline: 'none',
};

function statusTextStyle(kind: 'ok' | 'err'): React.CSSProperties {
  return {
    fontSize: 11.5,
    color: kind === 'ok' ? '#6ee7b7' : '#fda4af',
  };
}

const sessionRowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 10,
  padding: '9px 11px',
  borderRadius: 10,
  background: 'rgba(15, 23, 42, 0.55)',
  border: '1px solid #1e293b',
};

const thisDeviceBadgeStyle: React.CSSProperties = {
  padding: '2px 7px',
  borderRadius: 999,
  background: 'rgba(52, 211, 153, 0.14)',
  border: '1px solid rgba(52, 211, 153, 0.35)',
  color: '#6ee7b7',
  fontSize: 10.5,
  fontWeight: 600,
};

const footerStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 10,
  padding: '12px 18px',
  borderTop: '1px solid rgba(148, 163, 184, 0.14)',
  background: 'rgba(15, 23, 42, 0.55)',
};

const primaryBtnStyle: React.CSSProperties = {
  background: '#0284c7',
  color: '#fff',
  border: '1px solid #38bdf8',
  borderRadius: 9,
  padding: '8px 18px',
  fontSize: 12.5,
  fontWeight: 600,
  cursor: 'pointer',
};

const secondaryBtnStyle: React.CSSProperties = {
  background: '#1e293b',
  color: '#f8fafc',
  border: '1px solid #334155',
  borderRadius: 9,
  padding: '8px 14px',
  fontSize: 12.5,
  fontWeight: 500,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

const miniSecondaryBtnStyle: React.CSSProperties = {
  background: '#1e293b',
  color: '#e2e8f0',
  border: '1px solid #334155',
  borderRadius: 7,
  padding: '5px 10px',
  fontSize: 11.5,
  fontWeight: 500,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

const dangerBtnStyle: React.CSSProperties = {
  background: 'rgba(244, 63, 94, 0.14)',
  color: '#fda4af',
  border: '1px solid rgba(251, 113, 133, 0.35)',
  borderRadius: 8,
  padding: '6px 12px',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

const miniDangerBtnStyle: React.CSSProperties = {
  background: 'rgba(244, 63, 94, 0.12)',
  color: '#fda4af',
  border: '1px solid rgba(251, 113, 133, 0.3)',
  borderRadius: 7,
  padding: '4px 9px',
  fontSize: 11,
  fontWeight: 600,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};
