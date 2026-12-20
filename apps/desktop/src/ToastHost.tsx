export interface ToastItem {
  id: string;
  message: string;
  tone?: 'info' | 'success' | 'warning' | 'danger';
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastHostProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

const TONE_COLOR: Record<NonNullable<ToastItem['tone']>, string> = {
  info: '#38bdf8',
  success: '#34d399',
  warning: '#fbbf24',
  danger: '#fb7185',
};

export function ToastHost({ toasts, onDismiss }: ToastHostProps) {
  if (toasts.length === 0) return null;
  return (
    <div
      style={{
        position: 'fixed',
        bottom: 62,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 95,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        alignItems: 'center',
        pointerEvents: 'none',
        maxWidth: 'calc(100vw - 24px)',
      }}
    >
      {toasts.map((t) => {
        const dot = TONE_COLOR[t.tone ?? 'info'];
        return (
          <div
            key={t.id}
            className="sc-toast-in"
            role="status"
            style={{
              pointerEvents: 'auto',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '9px 12px',
              borderRadius: 11,
              background: 'rgba(15, 23, 42, 0.96)',
              border: `1px solid ${dot}55`,
              boxShadow: '0 12px 28px rgba(0,0,0,0.5)',
              color: '#f8fafc',
              fontSize: 12.5,
              fontWeight: 500,
              backdropFilter: 'blur(12px)',
            }}
          >
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: dot,
                flexShrink: 0,
              }}
            />
            <span>{t.message}</span>
            {t.actionLabel && t.onAction && (
              <button
                onClick={() => {
                  t.onAction?.();
                  onDismiss(t.id);
                }}
                className="sc-btn"
                style={{
                  background: `${dot}22`,
                  border: `1px solid ${dot}66`,
                  color: dot,
                  borderRadius: 7,
                  padding: '3px 9px',
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {t.actionLabel}
              </button>
            )}
            <button
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              style={{
                background: 'transparent',
                border: 'none',
                color: '#64748b',
                fontSize: 15,
                cursor: 'pointer',
                padding: '0 2px',
                lineHeight: 1,
              }}
            >
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}
