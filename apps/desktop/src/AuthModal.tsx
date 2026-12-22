import { useEffect, useState } from 'react';
import { loginApi, registerApi, type AuthResponse } from './api';
import { assetUrl } from './assets';
import { loadSettings } from './settings';

export interface AuthModalProps {
  mode: 'login' | 'register';
  dismissible?: boolean;
  onSuccess: (res: AuthResponse) => void;
  onClose?: () => void;
}

export function AuthModal({
  mode,
  dismissible = false,
  onSuccess,
  onClose,
}: AuthModalProps) {
  const [activeMode, setActiveMode] = useState<'login' | 'register'>(mode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setActiveMode(mode);
    setError(null);
    setFieldErrors({});
  }, [mode]);

  useEffect(() => {
    if (!dismissible || !onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dismissible, onClose]);

  const switchMode = (next: 'login' | 'register') => {
    setActiveMode(next);
    setError(null);
    setFieldErrors({});
  };

  const validate = (): boolean => {
    const nextErrors: Record<string, string> = {};
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      nextErrors.email = 'Enter a valid email address.';
    }
    if (activeMode === 'register') {
      if (name.trim().length < 1) {
        nextErrors.name = 'Display name is required.';
      }
      if (password.length < 8) {
        nextErrors.password = 'Use at least 8 characters.';
      }
      if (password !== confirmPassword) {
        nextErrors.confirmPassword = 'Passwords do not match.';
      }
    } else if (!password) {
      nextErrors.password = 'Enter your password.';
    }
    setFieldErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!validate()) return;
    setSubmitting(true);
    try {
      const trimmedEmail = email.trim();
      const res =
        activeMode === 'register'
          ? await registerApi({
              email: trimmedEmail,
              name: name.trim(),
              password,
              settings: loadSettings(),
            })
          : await loginApi({
              email: trimmedEmail,
              password,
            });
      onSuccess(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={() => {
        if (dismissible && onClose) onClose();
      }}
      style={overlayStyle}
      role="dialog"
      aria-modal="true"
      aria-labelledby="scripta-auth-title"
    >
      <div style={backdropGlow} />
      <div onClick={(e) => e.stopPropagation()} style={cardStyle}>
        <div style={headerStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={logoMarkWrap}>
              <img
                src={assetUrl('logo_with_text.png')}
                alt="Scripta"
                style={logoImgStyle}
              />
            </div>
          </div>
          {dismissible && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close authentication dialog"
              className="sc-btn"
              style={closeBtnStyle}
            >
              ×
            </button>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <h2 id="scripta-auth-title" style={titleStyle}>
            {activeMode === 'login' ? 'Welcome back' : 'Create your account'}
          </h2>
          <p style={subtitleStyle}>
            {activeMode === 'login'
              ? 'Sign in to access your notebooks, diagrams, and synced preferences.'
              : 'Keep your notebooks private and synced across sessions on this server.'}
          </p>
        </div>

        <div role="tablist" aria-label="Authentication mode" style={tabBarStyle}>
          <button
            type="button"
            role="tab"
            aria-selected={activeMode === 'login'}
            onClick={() => switchMode('login')}
            className="sc-btn"
            style={tabBtnStyle(activeMode === 'login')}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeMode === 'register'}
            onClick={() => switchMode('register')}
            className="sc-btn"
            style={tabBtnStyle(activeMode === 'register')}
          >
            Create account
          </button>
        </div>

        {error && (
          <div role="alert" style={errorBannerStyle}>
            <AlertDot />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
          {activeMode === 'register' && (
            <label style={fieldWrapStyle}>
              <span style={labelStyle}>Display name</span>
              <input
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (fieldErrors.name) setFieldErrors((prev) => ({ ...prev, name: '' }));
                }}
                placeholder="Alex Rivera"
                style={inputStyle(Boolean(fieldErrors.name))}
                disabled={submitting}
              />
              {fieldErrors.name && <span style={fieldErrorStyle}>{fieldErrors.name}</span>}
            </label>
          )}

          <label style={fieldWrapStyle}>
            <span style={labelStyle}>Email</span>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: '' }));
              }}
              placeholder="you@example.com"
              style={inputStyle(Boolean(fieldErrors.email))}
              disabled={submitting}
            />
            {fieldErrors.email && <span style={fieldErrorStyle}>{fieldErrors.email}</span>}
          </label>

          <label style={fieldWrapStyle}>
            <span style={labelStyle}>Password</span>
            <div style={passwordRowStyle}>
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete={activeMode === 'register' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: '' }));
                }}
                placeholder={activeMode === 'register' ? 'At least 8 characters' : 'Enter your password'}
                style={{ ...inputStyle(Boolean(fieldErrors.password)), paddingRight: 58 }}
                disabled={submitting}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                style={togglePwBtnStyle}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
            {fieldErrors.password && <span style={fieldErrorStyle}>{fieldErrors.password}</span>}
          </label>

          {activeMode === 'register' && (
            <label style={fieldWrapStyle}>
              <span style={labelStyle}>Confirm password</span>
              <div style={passwordRowStyle}>
                <input
                  type={showConfirm ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (fieldErrors.confirmPassword) {
                      setFieldErrors((prev) => ({ ...prev, confirmPassword: '' }));
                    }
                  }}
                  placeholder="Re-enter your password"
                  style={{ ...inputStyle(Boolean(fieldErrors.confirmPassword)), paddingRight: 58 }}
                  disabled={submitting}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((v) => !v)}
                  aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                  style={togglePwBtnStyle}
                >
                  {showConfirm ? 'Hide' : 'Show'}
                </button>
              </div>
              {fieldErrors.confirmPassword && (
                <span style={fieldErrorStyle}>{fieldErrors.confirmPassword}</span>
              )}
            </label>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="sc-btn"
            style={{ ...submitBtnStyle, opacity: submitting ? 0.72 : 1 }}
          >
            {submitting
              ? activeMode === 'login'
                ? 'Signing in…'
                : 'Creating account…'
              : activeMode === 'login'
                ? 'Sign in'
                : 'Create account'}
          </button>
        </form>

        <div style={footerNoteStyle}>
          {activeMode === 'login' ? (
            <>
              New to Scripta?{' '}
              <button type="button" onClick={() => switchMode('register')} style={linkBtnStyle}>
                Create an account
              </button>
            </>
          ) : (
            <>
              Already have an account?{' '}
              <button type="button" onClick={() => switchMode('login')} style={linkBtnStyle}>
                Sign in
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function AlertDot() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flexShrink: 0 }}
    >
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  );
}

const overlayStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 100,
  background: 'rgba(2, 6, 23, 0.82)',
  backdropFilter: 'blur(12px)',
  WebkitBackdropFilter: 'blur(12px)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 16,
  overflowY: 'auto',
};

const backdropGlow: React.CSSProperties = {
  position: 'fixed',
  top: '20%',
  left: '50%',
  transform: 'translateX(-50%)',
  width: 520,
  height: 360,
  borderRadius: '50%',
  background: 'radial-gradient(circle, rgba(56,189,248,0.14), transparent 70%)',
  pointerEvents: 'none',
};

const cardStyle: React.CSSProperties = {
  position: 'relative',
  width: 420,
  maxWidth: '100%',
  background: 'rgba(11, 18, 32, 0.92)',
  border: '1px solid rgba(148, 163, 184, 0.22)',
  borderRadius: 18,
  padding: 24,
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
  boxShadow: '0 24px 64px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255,255,255,0.06)',
};

const headerStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
};

const logoMarkWrap: React.CSSProperties = {
  width: 118,
  height: 32,
  overflow: 'hidden',
  display: 'flex',
  alignItems: 'center',
};

const logoImgStyle: React.CSSProperties = {
  width: '100%',
  height: '100%',
  objectFit: 'cover',
  objectPosition: 'center',
  filter: 'invert(1)',
  mixBlendMode: 'screen',
};

const closeBtnStyle: React.CSSProperties = {
  width: 30,
  height: 30,
  borderRadius: 8,
  border: '1px solid transparent',
  background: 'transparent',
  color: '#94a3b8',
  fontSize: 20,
  lineHeight: 1,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
};

const titleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 21,
  fontWeight: 700,
  letterSpacing: -0.4,
  color: '#f8fafc',
};

const subtitleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 12.5,
  lineHeight: 1.5,
  color: '#94a3b8',
};

const tabBarStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: 4,
  padding: 4,
  borderRadius: 10,
  background: 'rgba(2, 6, 23, 0.6)',
  border: '1px solid rgba(148, 163, 184, 0.14)',
};

function tabBtnStyle(active: boolean): React.CSSProperties {
  return {
    padding: '7px 12px',
    borderRadius: 7,
    border: active ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid transparent',
    background: active ? 'rgba(2, 132, 199, 0.25)' : 'transparent',
    color: active ? '#e0f2fe' : '#94a3b8',
    fontSize: 12.5,
    fontWeight: active ? 600 : 500,
    cursor: 'pointer',
  };
}

const errorBannerStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '9px 12px',
  borderRadius: 10,
  background: 'rgba(244, 63, 94, 0.12)',
  border: '1px solid rgba(251, 113, 133, 0.38)',
  color: '#fda4af',
  fontSize: 12.5,
  lineHeight: 1.4,
};

const fieldWrapStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 5,
};

const labelStyle: React.CSSProperties = {
  fontSize: 12,
  fontWeight: 600,
  color: '#cbd5e1',
};

function inputStyle(hasError: boolean): React.CSSProperties {
  return {
    width: '100%',
    padding: '10px 12px',
    borderRadius: 10,
    background: 'rgba(2, 6, 23, 0.65)',
    border: `1px solid ${hasError ? 'rgba(251, 113, 133, 0.7)' : 'rgba(148, 163, 184, 0.22)'}`,
    color: '#f8fafc',
    fontSize: 13.5,
    outline: 'none',
    transition: 'border-color 0.15s ease',
  };
}

const passwordRowStyle: React.CSSProperties = {
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
};

const togglePwBtnStyle: React.CSSProperties = {
  position: 'absolute',
  right: 8,
  padding: '4px 8px',
  borderRadius: 6,
  border: 'none',
  background: 'rgba(30, 41, 59, 0.85)',
  color: '#94a3b8',
  fontSize: 11,
  fontWeight: 600,
  cursor: 'pointer',
};

const fieldErrorStyle: React.CSSProperties = {
  fontSize: 11.5,
  color: '#fda4af',
};

const submitBtnStyle: React.CSSProperties = {
  marginTop: 4,
  width: '100%',
  padding: '11px 16px',
  borderRadius: 10,
  border: '1px solid #38bdf8',
  background: 'linear-gradient(135deg, #0284c7, #0369a1)',
  color: '#fff',
  fontSize: 13.5,
  fontWeight: 600,
  cursor: 'pointer',
  boxShadow: '0 8px 20px rgba(2, 132, 199, 0.28)',
};

const footerNoteStyle: React.CSSProperties = {
  textAlign: 'center',
  fontSize: 12,
  color: '#94a3b8',
  paddingTop: 4,
  borderTop: '1px solid rgba(148, 163, 184, 0.12)',
};

const linkBtnStyle: React.CSSProperties = {
  background: 'none',
  border: 'none',
  color: '#7dd3fc',
  fontWeight: 600,
  fontSize: 12,
  cursor: 'pointer',
  padding: 0,
};
