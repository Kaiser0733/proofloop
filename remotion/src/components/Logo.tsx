import React from 'react';
import { COLORS, FONT } from '../timeline';

export const Logo: React.FC<{ size: number; radius?: number; glow?: number; style?: React.CSSProperties }> = ({
  size,
  radius,
  glow = 0,
  style,
}) => {
  const r = radius ?? Math.round(size * 0.27);
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: r,
        background: `linear-gradient(145deg, #7C7BFF 0%, ${COLORS.indigo} 42%, #4338CA 100%)`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: `0 ${size * 0.12}px ${size * 0.4}px rgba(49,46,129,0.55), 0 0 ${size * 0.6}px rgba(99,102,241,${0.25 + glow * 0.35}), inset 0 ${size * 0.02}px 0 rgba(255,255,255,0.35)`,
        flexShrink: 0,
        ...style,
      }}
    >
      <span
        style={{
          fontFamily: FONT.display,
          fontWeight: 700,
          fontSize: size * 0.56,
          lineHeight: 1,
          color: '#FFFFFF',
          transform: 'translateY(-2%)',
          letterSpacing: '-0.02em',
        }}
      >
        P
      </span>
    </div>
  );
};
