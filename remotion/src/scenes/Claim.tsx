import React from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { COLORS, FONT } from '../timeline';
import { fade, riseIn, sp } from '../anim';

const LINES: Array<{ text: string; color: string; delay: number }> = [
  { text: 'Login is fixed', color: COLORS.white, delay: 6 },
  { text: 'and verified', color: COLORS.white, delay: 18 },
  { text: 'end-to-end.', color: COLORS.greenBright, delay: 30 },
];

export const Claim: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const label = sp(frame, fps, 0, { damping: 16, stiffness: 140 });
  const stamp = spring({
    frame: Math.max(0, frame - 56),
    fps,
    config: { damping: 11, stiffness: 170, mass: 0.65 },
  });
  const ring = interpolate(frame, [56, 88], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const ringOpacity = interpolate(frame, [56, 60, 88], [0, 0.55, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill>
      {/* giant ghost quote mark */}
      <div
        style={{
          position: 'absolute',
          right: 60,
          top: -110,
          fontFamily: FONT.display,
          fontWeight: 700,
          fontSize: 620,
          lineHeight: 1,
          color: 'rgba(255,255,255,0.035)',
          transform: `translateY(${Math.sin(frame / 40) * 8}px)`,
          userSelect: 'none',
        }}
      >
        “
      </div>

      {/* label */}
      <div
        style={{
          position: 'absolute',
          left: 140,
          top: 176,
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          fontFamily: FONT.mono,
          fontSize: 26,
          fontWeight: 700,
          letterSpacing: '0.22em',
          color: COLORS.amberSoft,
          opacity: Math.min(1, label * 1.5),
          transform: `translateY(${(1 - label) * 24}px)`,
        }}
      >
        <span
          style={{
            width: 12,
            height: 12,
            borderRadius: '50%',
            background: COLORS.amber,
            boxShadow: `0 0 16px ${COLORS.amber}`,
          }}
        />
        THE AGENT SAYS
      </div>

      {/* real claim quote */}
      <div style={{ position: 'absolute', left: 134, top: 252 }}>
        {LINES.map((line) => {
          const s = sp(frame, fps, line.delay, { damping: 15, stiffness: 140, mass: 0.8 });
          return (
            <div
              key={line.text}
              style={{
                fontFamily: FONT.display,
                fontWeight: 700,
                fontSize: 150,
                lineHeight: 1.04,
                letterSpacing: '-0.042em',
                color: line.color,
                opacity: Math.min(1, s * 1.8),
                transform: `translateY(${(1 - s) * 58}px)`,
                whiteSpace: 'nowrap',
                ...(line.text === 'end-to-end.'
                  ? { textShadow: '0 0 46px rgba(52,211,153,0.28)' }
                  : {}),
              }}
            >
              {line.text}
            </div>
          );
        })}
      </div>

      {/* DONE stamp */}
      <div style={{ position: 'absolute', right: 152, top: 330, width: 420, height: 280 }}>
        <div
          style={{
            position: 'absolute',
            inset: -40,
            borderRadius: '50%',
            border: `2px solid ${COLORS.greenBright}`,
            opacity: ringOpacity,
            transform: `scale(${0.55 + ring * 0.85})`,
          }}
        />
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: frame >= 56 ? Math.min(1, stamp * 2.5) : 0,
            transform: `scale(${2.1 - 1.1 * stamp}) rotate(${-11 + 5 * stamp}deg)`,
          }}
        >
          <div
            style={{
              padding: '22px 44px 26px',
              borderRadius: 26,
              border: `6px solid ${COLORS.greenBright}`,
              boxShadow: `0 0 0 3px rgba(52,211,153,0.18), 0 0 44px rgba(16,185,129,0.28), inset 0 0 28px rgba(16,185,129,0.12)`,
              background: 'rgba(6,22,18,0.72)',
              textAlign: 'center',
            }}
          >
            <div
              style={{
                fontFamily: FONT.display,
                fontWeight: 700,
                fontSize: 96,
                lineHeight: 1,
                letterSpacing: '-0.03em',
                color: COLORS.greenBright,
                whiteSpace: 'nowrap',
              }}
            >
              DONE ✓
            </div>
            <div
              style={{
                marginTop: 12,
                fontFamily: FONT.mono,
                fontWeight: 700,
                fontSize: 20,
                letterSpacing: '0.2em',
                color: 'rgba(110,231,183,0.8)',
              }}
            >
              AGENT CLAIM
            </div>
          </div>
        </div>
      </div>

      {/* source file */}
      <div
        style={{
          position: 'absolute',
          left: 140,
          bottom: 96,
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          fontFamily: FONT.mono,
          fontSize: 23,
          color: COLORS.muted,
          opacity: fade(frame, 78, 100),
          transform: `translateY(${interpolate(frame, [78, 100], [14, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })}px)`,
        }}
      >
        <span
          style={{
            padding: '8px 14px',
            borderRadius: 10,
            border: '1px solid rgba(255,255,255,0.14)',
            background: 'rgba(255,255,255,0.04)',
            color: COLORS.soft,
            fontSize: 19,
            letterSpacing: '0.08em',
          }}
        >
          AGENT DONE MESSAGE
        </span>
        <span>runs/demo/attempt-1/done.md</span>
      </div>
    </AbsoluteFill>
  );
};
