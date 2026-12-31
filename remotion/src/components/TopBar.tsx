import React from 'react';
import { COLORS, FONT } from '../timeline';
import { Logo } from './Logo';

export const TopBar: React.FC<{
  chapter: string;
  accent: string;
  runId: string;
  opacity?: number;
}> = ({ chapter, accent, runId, opacity = 1 }) => {
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        right: 0,
        height: 72,
        padding: '0 56px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        opacity,
        zIndex: 40,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <Logo size={34} />
        <span
          style={{
            fontFamily: FONT.display,
            fontWeight: 600,
            fontSize: 25,
            letterSpacing: '-0.02em',
            color: COLORS.white,
          }}
        >
          ProofLoop
        </span>
      </div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          fontFamily: FONT.mono,
          fontSize: 17,
          letterSpacing: '0.14em',
          color: COLORS.muted,
          textTransform: 'uppercase',
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 10, color: accent }}>
          <span
            style={{
              width: 9,
              height: 9,
              borderRadius: '50%',
              background: accent,
              boxShadow: `0 0 12px ${accent}`,
            }}
          />
          {chapter}
        </span>
        <span style={{ color: 'rgba(255,255,255,0.22)' }}>/</span>
        <span>real step 5 run · {runId}</span>
      </div>
    </div>
  );
};
