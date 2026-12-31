import React from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { COLORS, FONT } from '../timeline';
import { deterministic, fade, riseIn, pulse, sp } from '../anim';
import { Logo } from '../components/Logo';
import runData from '../generated/run-data.json';

const URL = 'github.com/Kaiser0733/proofloop';

export const EndCard: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const logoIn = spring({ frame: Math.max(0, frame - 4), fps, config: { damping: 12, stiffness: 160, mass: 0.75 } });
  const wordIn = spring({ frame: Math.max(0, frame - 10), fps, config: { damping: 15, stiffness: 140, mass: 0.8 } });
  const urlIn = spring({ frame: Math.max(0, frame - 42), fps, config: { damping: 14, stiffness: 140, mass: 0.75 } });
  const ringP = interpolate(frame, [4, 54], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const ringO = interpolate(frame, [4, 8, 54], [0, 0.55, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const urlGlow = 0.5 + 0.5 * pulse(frame, 74);

  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
      {/* expanding rings from logo */}
      <div style={{ position: 'absolute', left: '50%', top: 348, width: 0, height: 0 }}>
        {[0, 1].map((i) => (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: -(200 + ringP * 620 + i * 120),
              top: -(200 + ringP * 620 + i * 120),
              width: (200 + ringP * 620 + i * 120) * 2,
              height: (200 + ringP * 620 + i * 120) * 2,
              borderRadius: '50%',
              border: `1.5px solid rgba(165,180,252,${ringO * (i === 0 ? 1 : 0.55)})`,
            }}
          />
        ))}
      </div>

      {/* drifting deterministic particles */}
      {Array.from({ length: 26 }).map((_, i) => {
        const baseX = deterministic(i, 11) * 1920;
        const baseY = deterministic(i, 12) * 1080;
        const x = baseX + Math.sin(frame / 60 + i) * 26;
        const y = (baseY - frame * (0.35 + deterministic(i, 13) * 0.5) + 1080) % 1080;
        const size = 2 + deterministic(i, 14) * 4;
        const c = i % 3 === 0 ? COLORS.greenBright : i % 3 === 1 ? COLORS.indigoLight : '#FFFFFF';
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: x,
              top: y,
              width: size,
              height: size,
              borderRadius: '50%',
              background: c,
              opacity: 0.18 + deterministic(i, 15) * 0.32,
              boxShadow: `0 0 ${size * 3}px ${c}`,
            }}
          />
        );
      })}

      {/* logo lockup */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 36, marginBottom: 42, marginTop: -70 }}>
        <div
          style={{
            opacity: Math.min(1, logoIn * 2),
            transform: `scale(${1.5 - 0.5 * logoIn}) rotate(${(1 - logoIn) * -14}deg)`,
          }}
        >
          <Logo size={116} glow={0.8} />
        </div>
        <div
          style={{
            fontFamily: FONT.display,
            fontWeight: 700,
            fontSize: 168,
            lineHeight: 1,
            letterSpacing: '-0.05em',
            color: COLORS.white,
            opacity: Math.min(1, wordIn * 1.6),
            transform: `translateX(${(1 - wordIn) * 44}px)`,
            textShadow: '0 16px 60px rgba(99,102,241,0.28)',
          }}
        >
          ProofLoop
        </div>
      </div>

      {/* tagline */}
      <div
        style={{
          fontFamily: FONT.sans,
          fontWeight: 500,
          fontSize: 50,
          letterSpacing: '-0.025em',
          color: COLORS.soft,
          marginBottom: 54,
          ...riseIn(frame, fps, 24, 26),
        }}
      >
        Done is a claim. <span style={{ color: COLORS.greenBright, fontWeight: 700 }}>Video is proof.</span>
      </div>

      {/* URL pill */}
      <div
        style={{
          height: 116,
          padding: '0 54px',
          borderRadius: 999,
          display: 'flex',
          alignItems: 'center',
          gap: 22,
          background: 'linear-gradient(180deg, rgba(99,102,241,0.22) 0%, rgba(49,46,129,0.28) 100%)',
          border: '1.5px solid rgba(165,180,252,0.55)',
          boxShadow: `0 24px 70px rgba(0,0,0,0.45), 0 0 ${38 + urlGlow * 26}px rgba(99,102,241,0.38), inset 0 1px 0 rgba(255,255,255,0.18)`,
          opacity: frame >= 42 ? Math.min(1, urlIn * 2) : 0,
          transform: `translateY(${(1 - urlIn) * 30}px) scale(${0.9 + 0.1 * urlIn})`,
        }}
      >
        <svg width="42" height="42" viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0 }}>
          <path
            d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"
            stroke="#C7D2FE"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span
          style={{
            fontFamily: FONT.mono,
            fontWeight: 700,
            fontSize: 47,
            letterSpacing: '-0.02em',
            color: COLORS.white,
          }}
        >
          {URL}
        </span>
      </div>

      {/* meta */}
      <div
        style={{
          marginTop: 44,
          display: 'flex',
          alignItems: 'center',
          gap: 18,
          fontFamily: FONT.mono,
          fontSize: 22,
          letterSpacing: '0.1em',
          color: COLORS.muted,
          textTransform: 'uppercase',
          ...riseIn(frame, fps, 64, 18),
        }}
      >
        <span>Step Code plugin</span>
        <span style={{ color: 'rgba(255,255,255,0.25)' }}>·</span>
        <span>Step 5 judge</span>
        <span style={{ color: 'rgba(255,255,255,0.25)' }}>·</span>
        <span>MIT</span>
      </div>
      <div
        style={{
          marginTop: 20,
          fontFamily: FONT.mono,
          fontSize: 20,
          letterSpacing: '0.04em',
          color: COLORS.dim,
          opacity: fade(frame, 78, 98),
        }}
      >
        Built by Kaiser0733 · real run {runIdShort()}
      </div>
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 22,
          height: 3,
          background: `linear-gradient(90deg, transparent, rgba(99,102,241,${0.3 + 0.2 * urlGlow}), transparent)`,
        }}
      />
    </AbsoluteFill>
  );
};

const runIdShort = () => runData.runId;
