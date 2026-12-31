import React from 'react';
import { COLORS, FONT } from '../timeline';
import { clamp01, sp } from '../anim';
import { CLAIM_LABELS, ClaimRow, VERDICT_STYLE } from '../verdict';

export const VerdictRows: React.FC<{
  claims: ClaimRow[];
  frame: number;
  fps: number;
  startFrame?: number;
  step?: number;
  highlightId?: string | null;
  highlightFrame?: number;
  highlightColor?: string;
}> = ({
  claims,
  frame,
  fps,
  startFrame = 22,
  step = 8,
  highlightId = null,
  highlightFrame = 100,
  highlightColor = COLORS.red,
}) => {
  return (
    <div>
      {claims.map((claim, i) => {
        const s = sp(frame, fps, startFrame + i * step, { damping: 16, stiffness: 150, mass: 0.7 });
        const v = VERDICT_STYLE[claim.verdict];
        const isHighlighted = highlightId === claim.id;
        const hl = isHighlighted ? sp(frame, fps, highlightFrame, { damping: 15, stiffness: 140, mass: 0.7 }) : 0;
        return (
          <div
            key={claim.id}
            style={{
              display: 'grid',
              gridTemplateColumns: '64px 1fr auto',
              alignItems: 'center',
              gap: 10,
              padding: '13px 16px',
              marginBottom: 4,
              borderRadius: 16,
              border: `1.5px solid ${isHighlighted ? `${highlightColor}${Math.round(hl * 0.55 * 255).toString(16).padStart(2, '0')}` : 'rgba(255,255,255,0.055)'}`,
              background: isHighlighted ? `rgba(244,63,94,${0.09 * hl})` : 'rgba(255,255,255,0.025)',
              boxShadow: isHighlighted ? `0 0 ${34 * hl}px rgba(244,63,94,${0.2 * hl})` : 'none',
              opacity: Math.min(1, s * 1.8),
              transform: `translateX(${(1 - s) * 46}px)`,
            }}
          >
            <div
              style={{
                fontFamily: FONT.mono,
                fontWeight: 700,
                fontSize: 21,
                color: isHighlighted ? v.color : COLORS.muted,
                letterSpacing: '0.02em',
              }}
            >
              {claim.id}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
              <div
                style={{
                  fontFamily: FONT.sans,
                  fontWeight: 600,
                  fontSize: 29,
                  lineHeight: 1.15,
                  letterSpacing: '-0.015em',
                  color: COLORS.white,
                }}
              >
                {CLAIM_LABELS[claim.id] || claim.id}
              </div>
              <div
                style={{
                  fontFamily: FONT.mono,
                  fontSize: 18.5,
                  lineHeight: 1.25,
                  color: COLORS.muted,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {claim.timestamps.map((t) => `▸ ${t}`).join('   ')}
              </div>
            </div>
            <div
              style={{
                fontFamily: FONT.mono,
                fontWeight: 700,
                fontSize: 18,
                letterSpacing: '0.06em',
                padding: '8px 16px',
                borderRadius: 999,
                color: v.color,
                background: v.bg,
                border: `1px solid ${v.border}`,
                whiteSpace: 'nowrap',
              }}
            >
              {v.label}
            </div>
          </div>
        );
      })}
    </div>
  );
};
