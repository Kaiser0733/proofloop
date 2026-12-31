import React from 'react';
import { COLORS, FONT } from '../timeline';

export const WIN = {
  x: 144,
  y: 84,
  w: 1632,
  h: 918,
  chrome: 46,
} as const;

export const FootageWindow: React.FC<{
  title: string;
  url: string;
  meta: string;
  accent: string;
  children: React.ReactNode;
  style?: React.CSSProperties;
  glowStrength?: number;
}> = ({ title, url, meta, accent, children, style, glowStrength = 0.22 }) => {
  return (
    <div
      style={{
        position: 'absolute',
        left: WIN.x,
        top: WIN.y,
        width: WIN.w,
        height: WIN.h + WIN.chrome,
        borderRadius: 28,
        background: '#0B1222',
        border: '1.5px solid rgba(255,255,255,0.14)',
        boxShadow: `0 44px 120px rgba(0,0,0,0.65), 0 0 90px ${accent}${Math.round(glowStrength * 255)
          .toString(16)
          .padStart(2, '0')}, inset 0 1px 0 rgba(255,255,255,0.08)`,
        overflow: 'hidden',
        ...style,
      }}
    >
      {/* chrome bar */}
      <div
        style={{
          height: WIN.chrome,
          display: 'flex',
          alignItems: 'center',
          padding: '0 22px',
          position: 'relative',
          background: 'linear-gradient(180deg, #111A30 0%, #0B1222 100%)',
          borderBottom: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <div style={{ display: 'flex', gap: 9, marginRight: 22 }}>
          {['#FF5F57', '#FEBC2E', '#28C840'].map((c) => (
            <div key={c} style={{ width: 13, height: 13, borderRadius: '50%', background: c, opacity: 0.85 }} />
          ))}
        </div>
        <div
          style={{
            fontFamily: FONT.mono,
            fontSize: 18,
            color: '#A9B6CC',
            letterSpacing: '0.02em',
            whiteSpace: 'nowrap',
          }}
        >
          {title}
        </div>
        <div
          style={{
            position: 'absolute',
            left: '50%',
            transform: 'translateX(-50%)',
            height: 30,
            padding: '0 18px',
            borderRadius: 9,
            background: 'rgba(255,255,255,0.06)',
            border: '1px solid rgba(255,255,255,0.08)',
            display: 'flex',
            alignItems: 'center',
            gap: 9,
            fontFamily: FONT.mono,
            fontSize: 16,
            color: '#9FB0C8',
            maxWidth: 560,
            overflow: 'hidden',
          }}
        >
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              border: '1.5px solid #6EE7B7',
              display: 'inline-block',
            }}
          />
          {url}
        </div>
        <div
          style={{
            marginLeft: 'auto',
            fontFamily: FONT.mono,
            fontSize: 16,
            color: COLORS.dim,
            letterSpacing: '0.04em',
            whiteSpace: 'nowrap',
          }}
        >
          {meta}
        </div>
      </div>
      {/* footage */}
      <div
        style={{
          position: 'relative',
          width: WIN.w,
          height: WIN.h,
          overflow: 'hidden',
          background: '#02040A',
        }}
      >
        {children}
      </div>
    </div>
  );
};
