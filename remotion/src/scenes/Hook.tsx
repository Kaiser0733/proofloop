import React from 'react';
import { AbsoluteFill, interpolate, interpolateColors, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { COLORS, FONT } from '../timeline';
import { fade, pulse } from '../anim';

export const Hook: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const s1 = spring({ frame, fps, config: { damping: 17, stiffness: 130, mass: 0.75 } });
  const s2 = spring({
    frame: Math.max(0, frame - 36),
    fps,
    config: { damping: 13, stiffness: 165, mass: 0.8 },
  });
  const strike = spring({
    frame: Math.max(0, frame - 25),
    fps,
    config: { damping: 20, stiffness: 160, mass: 0.6 },
  });
  const underline = spring({
    frame: Math.max(0, frame - 45),
    fps,
    config: { damping: 18, stiffness: 130, mass: 0.7 },
  });

  const claimColor = interpolateColors(frame, [22, 36], [COLORS.white, COLORS.redSoft]);
  const line2Blur = interpolate(s2, [0, 1], [16, 0]);
  const beamX = interpolate(frame, [34, 72], [-700, 2300], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const beamOpacity = interpolate(frame, [34, 44, 64, 74], [0, 0.5, 0.35, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill>
      {/* decorative video-proof rings */}
      <div
        style={{
          position: 'absolute',
          left: 1240,
          top: 190,
          width: 640,
          height: 640,
          opacity: fade(frame, 0, 24, 0, 1),
        }}
      >
        {[0, 1, 2].map((i) => {
          const r = 150 + i * 95;
          const rot = frame * (i % 2 === 0 ? 0.25 : -0.18) + i * 40;
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: 320 - r,
                top: 320 - r,
                width: r * 2,
                height: r * 2,
                borderRadius: '50%',
                border: `1.5px ${i === 1 ? 'dashed' : 'solid'} rgba(165,180,252,${0.2 - i * 0.045})`,
                transform: `rotate(${rot}deg)`,
              }}
            />
          );
        })}
        <div
          style={{
            position: 'absolute',
            left: 320 - 86,
            top: 320 - 86,
            width: 172,
            height: 172,
            borderRadius: '50%',
            border: '1.5px solid rgba(52,211,153,0.35)',
            background: 'rgba(16,185,129,0.06)',
            boxShadow: `0 0 ${36 + pulse(frame, 70) * 26}px rgba(16,185,129,0.18)`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              width: 0,
              height: 0,
              borderTop: '34px solid transparent',
              borderBottom: '34px solid transparent',
              borderLeft: '56px solid rgba(248,250,252,0.82)',
              marginLeft: 12,
              filter: 'drop-shadow(0 0 16px rgba(52,211,153,0.35))',
            }}
          />
        </div>
      </div>

      {/* sweeping light beam on the proof line */}
      <div
        style={{
          position: 'absolute',
          top: 380,
          left: beamX,
          width: 520,
          height: 420,
          background:
            'linear-gradient(100deg, transparent 0%, rgba(165,180,252,0.14) 45%, rgba(110,231,183,0.2) 50%, transparent 100%)',
          transform: 'skewX(-18deg)',
          opacity: beamOpacity,
          filter: 'blur(8px)',
          pointerEvents: 'none',
        }}
      />

      <div style={{ position: 'absolute', left: 136, top: 250 }}>
        {/* Line 1 */}
        <div
          style={{
            position: 'relative',
            fontFamily: FONT.display,
            fontWeight: 700,
            fontSize: 146,
            lineHeight: 1.02,
            letterSpacing: '-0.045em',
            color: COLORS.white,
            whiteSpace: 'nowrap',
            opacity: interpolate(frame, [0, 5], [0.7, 1], { extrapolateRight: 'clamp' }),
            transform: `translateY(${(1 - s1) * 64}px)`,
          }}
        >
          <span>Done is a </span>
          <span style={{ position: 'relative', display: 'inline-block', color: claimColor }}>
            claim.
            <span
              style={{
                position: 'absolute',
                left: '-2%',
                top: '52%',
                width: '104%',
                height: 12,
                borderRadius: 8,
                background: COLORS.red,
                boxShadow: `0 0 22px rgba(244,63,94,0.55)`,
                transformOrigin: 'left center',
                transform: `scaleX(${strike}) rotate(-1.6deg)`,
              }}
            />
          </span>
        </div>

        {/* Line 2 */}
        <div
          style={{
            marginTop: 16,
            fontFamily: FONT.display,
            fontWeight: 700,
            fontSize: 196,
            lineHeight: 1.0,
            letterSpacing: '-0.05em',
            whiteSpace: 'nowrap',
            opacity: frame >= 36 ? Math.min(1, s2 * 2.2) : 0,
            transform: `translateY(${(1 - s2) * 70}px) scale(${1.16 - 0.16 * s2})`,
            transformOrigin: 'left center',
            filter: `blur(${line2Blur}px)`,
            display: 'flex',
            gap: 34,
            alignItems: 'baseline',
          }}
        >
          <span style={{ color: COLORS.white }}>Video is</span>
          <span
            style={{
              position: 'relative',
              display: 'inline-block',
              background: `linear-gradient(100deg, #6EE7B7 0%, ${COLORS.greenBright} 45%, #A7F3D0 100%)`,
              WebkitBackgroundClip: 'text',
              backgroundClip: 'text',
              color: 'transparent',
              paddingRight: 10,
            }}
          >
            proof.
            <span
              style={{
                position: 'absolute',
                left: 4,
                bottom: -2,
                width: '92%',
                height: 10,
                borderRadius: 8,
                background: `linear-gradient(90deg, ${COLORS.greenBright}, rgba(110,231,183,0.1))`,
                boxShadow: '0 0 24px rgba(52,211,153,0.5)',
                transformOrigin: 'left center',
                transform: `scaleX(${underline})`,
              }}
            />
          </span>
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          left: 140,
          bottom: 84,
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          fontFamily: FONT.mono,
          fontSize: 22,
          letterSpacing: '0.05em',
          color: COLORS.muted,
          opacity: fade(frame, 76, 100),
        }}
      >
        <span style={{ width: 10, height: 10, borderRadius: '50%', background: COLORS.greenBright, boxShadow: `0 0 12px ${COLORS.greenBright}` }} />
        real recordings · real step 5 verdicts
      </div>
    </AbsoluteFill>
  );
};
