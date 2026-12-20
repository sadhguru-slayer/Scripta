import { useMemo } from 'react';
import type { BackgroundType } from '@scripta/shared';

interface PageThumbnailProps {
  bgType: BackgroundType;
  thumbnailSvg?: string;
  elementCount: number;
  height?: number;
  accent?: string;
}

export function PageThumbnail({
  bgType,
  thumbnailSvg,
  elementCount,
  height = 112,
  accent = '#38bdf8',
}: PageThumbnailProps) {
  const svgDataUrl = useMemo(() => {
    if (!thumbnailSvg) return null;
    try {
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(thumbnailSvg)}`;
    } catch {
      return null;
    }
  }, [thumbnailSvg]);

  return (
    <div
      style={{
        position: 'relative',
        height,
        background: 'linear-gradient(180deg, #070d1c 0%, #050912 100%)',
        borderBottom: '1px solid rgba(148, 163, 184, 0.1)',
        overflow: 'hidden',
      }}
    >
      <div style={patternStyle(bgType)} />
      {svgDataUrl ? (
        <img
          src={svgDataUrl}
          alt=""
          loading="lazy"
          draggable={false}
          style={{
            position: 'absolute',
            inset: 8,
            width: 'calc(100% - 16px)',
            height: 'calc(100% - 16px)',
            objectFit: 'contain',
            pointerEvents: 'none',
            filter: 'drop-shadow(0 2px 6px rgba(0, 0, 0, 0.45))',
          }}
        />
      ) : (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            color: '#475569',
            fontSize: 11,
            pointerEvents: 'none',
          }}
        >
          <span
            style={{
              width: 22,
              height: 2,
              borderRadius: 99,
              background: `${accent}44`,
            }}
          />
          <span>{elementCount > 0 ? `${elementCount} items saved` : 'Blank canvas'}</span>
        </div>
      )}

      <div
        style={{
          position: 'absolute',
          right: 8,
          bottom: 7,
          display: 'flex',
          alignItems: 'center',
          gap: 5,
        }}
      >
        {elementCount > 0 && (
          <span
            style={{
              fontSize: 10,
              fontWeight: 600,
              color: '#bae6fd',
              background: 'rgba(2, 132, 199, 0.22)',
              border: '1px solid rgba(56, 189, 248, 0.32)',
              borderRadius: 6,
              padding: '1.5px 6px',
            }}
          >
            {elementCount}
          </span>
        )}
        <span
          style={{
            fontSize: 9.5,
            fontWeight: 600,
            textTransform: 'uppercase',
            letterSpacing: 0.5,
            color: '#94a3b8',
            background: 'rgba(15, 23, 42, 0.88)',
            border: '1px solid rgba(148, 163, 184, 0.18)',
            borderRadius: 6,
            padding: '1.5px 6px',
          }}
        >
          {bgType || 'dots'}
        </span>
      </div>
    </div>
  );
}

function patternStyle(bgType: BackgroundType): React.CSSProperties {
  if (bgType === 'grid') {
    return {
      position: 'absolute',
      inset: 0,
      backgroundImage:
        'linear-gradient(to right, rgba(148,163,184,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.08) 1px, transparent 1px)',
      backgroundSize: '16px 16px',
    };
  }
  if (bgType === 'lined') {
    return {
      position: 'absolute',
      inset: 0,
      backgroundImage: 'linear-gradient(to bottom, rgba(56,189,248,0.14) 1px, transparent 1px)',
      backgroundSize: '100% 16px',
    };
  }
  if (bgType === 'plain') {
    return { position: 'absolute', inset: 0 };
  }
  return {
    position: 'absolute',
    inset: 0,
    backgroundImage: 'radial-gradient(rgba(148, 163, 184, 0.22) 1px, transparent 1px)',
    backgroundSize: '14px 14px',
  };
}
