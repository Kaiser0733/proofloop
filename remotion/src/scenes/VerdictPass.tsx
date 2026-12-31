import React from 'react';
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { COLORS, FONT } from '../timeline';
import { fade, riseIn, sp } from '../anim';
import { VerdictRows } from '../components/VerdictRows';
import type { ClaimRow } from '../verdict';
import { Confetti } from '../components/Confetti';
import runData from '../generated/run-data.json';

const attempt = runData.attempts[1];

export const VerdictPass: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const slam = spring({
    frame: Math.max(0, frame - 2),
    fps,
    config: { damping: 12, stiffness: 180, mass: 0.85 },
  });
  const rays = sp(frame, fps, 4, { damping: 16, stiffness: 110, mass: 0.8 });
  const shakeAmp = interpolate(frame, [2, 26], [10, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const shake = Math.sin(frame * 2.1) * shakeAmp;
  const passedCount = Math.round(
    interpolate(frame, [12, 44], [0, attempt.counts.pass], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
      easing: Easing.out(Easing.cubic),
    }),
  );
  const panelIn = sp(frame, fps, 10, { damping: 18, stiffness: 120, mass: 0.8 });
  const footerIn = sp(frame, fps, 96, { damping: 16, stiffness: 140, mass: 0.7 });

  return (
    <AbsoluteFill>
      {/* celebration rays behind PASS */}
      <div
        style={{
          position: 'absolute',
          left: 60,
          top: -20,
          width: 780,
          height: 780,
          borderRadius: '50%',
          background:
            'repeating-conic-gradient(from 0deg at 50% 50%, rgba(52,211,153,0.16) 0deg 2.5deg, transparent 2.5deg 13deg)',
          WebkitMaskImage: 'radial-gradient(circle at 50% 50%, black 0%, rgba(0,0,0,0.6) 38%, transparent 68%)',
          maskImage: 'radial-gradient(circle at 50% 50%, black 0%, rgba(0,0,0,0.6) 38%, transparent 68%)',
          opacity: Math.min(1, rays * 1.4) * 0.9,
          transform: `scale(${0.5 + 0.5 * rays}) rotate(${frame * 0.22}deg)`,
          pointerEvents: 'none',
        }}
      />
      <Confetti frame={frame} originX={400} originY={330} count={46} />

      {/* left column */}
      <div style={{ position: 'absolute', left: 108, top: 128, width: 780 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            fontFamily: FONT.mono,
            fontWeight: 700,
            fontSize: 24,
            letterSpacing: '0.2em',
            color: COLORS.greenSoft,
            ...riseIn(frame, fps, 0, 18),
          }}
        >
          <span style={{ width: 11, height: 11, borderRadius: '50%', background: COLORS.greenBright, boxShadow: `0 0 14px ${COLORS.greenBright}` }} />
          STEP 5 VERDICT · ATTEMPT 2
        </div>

        <div
          style={{
            marginTop: 8,
            marginLeft: -8,
            fontFamily: FONT.display,
            fontWeight: 700,
            fontSize: 272,
            lineHeight: 0.95,
            letterSpacing: '-0.055em',
            background: 'linear-gradient(180deg, #A7F3D0 0%, #34D399 42%, #047857 100%)',
            WebkitBackgroundClip: 'text',
            backgroundClip: 'text',
            color: 'transparent',
            filter: 'drop-shadow(0 18px 64px rgba(16,185,129,0.38))',
            opacity: frame >= 2 ? Math.min(1, slam * 2.4) : 0,
            transform: `translateY(${(1 - slam) * 44}px) translateX(${shake}px) scale(${1.28 - 0.28 * slam})`,
            transformOrigin: 'left center',
          }}
        >
          PASS
        </div>

        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 26, marginTop: 4, marginLeft: 6 }}>
          <div
            style={{
              fontFamily: FONT.display,
              fontWeight: 700,
              fontSize: 136,
              lineHeight: 0.95,
              letterSpacing: '-0.045em',
              color: COLORS.white,
              display: 'flex',
              alignItems: 'baseline',
              gap: 14,
              ...riseIn(frame, fps, 10, 30),
            }}
          >
            <span style={{ color: COLORS.greenBright }}>{passedCount}</span>
            <span style={{ color: COLORS.dim, fontSize: 96 }}>/</span>
            <span>{attempt.counts.total}</span>
          </div>
          <div
            style={{
              fontFamily: FONT.sans,
              fontWeight: 500,
              fontSize: 36,
              lineHeight: 1.15,
              color: COLORS.soft,
              paddingBottom: 12,
              ...riseIn(frame, fps, 16, 24),
            }}
          >
            claims
            <br />
            passed
          </div>
        </div>

        <div style={{ display: 'flex', gap: 14, marginTop: 30, marginLeft: 6, flexWrap: 'wrap' }}>
          {[
            { label: `PASS ${attempt.counts.pass}`, color: COLORS.greenSoft, border: 'rgba(52,211,153,0.45)', bg: 'rgba(16,185,129,0.12)' },
            { label: `FAIL ${attempt.counts.fail}`, color: COLORS.redSoft, border: 'rgba(244,63,94,0.35)', bg: 'rgba(244,63,94,0.08)' },
            { label: `UNVERIFIED ${attempt.counts.unverified}`, color: COLORS.amberSoft, border: 'rgba(245,158,11,0.35)', bg: 'rgba(245,158,11,0.08)' },
          ].map((p, i) => (
            <div
              key={p.label}
              style={{
                fontFamily: FONT.mono,
                fontWeight: 700,
                fontSize: 21,
                letterSpacing: '0.08em',
                padding: '11px 20px',
                borderRadius: 999,
                color: p.color,
                background: p.bg,
                border: `1px solid ${p.border}`,
                ...riseIn(frame, fps, 28 + i * 6, 20),
              }}
            >
              {p.label}
            </div>
          ))}
        </div>

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 12,
            marginTop: 30,
            marginLeft: 6,
            padding: '13px 22px',
            borderRadius: 14,
            background: 'rgba(16,185,129,0.10)',
            border: '1px solid rgba(52,211,153,0.35)',
            fontFamily: FONT.sans,
            fontWeight: 600,
            fontSize: 26,
            color: COLORS.greenSoft,
            ...riseIn(frame, fps, 48, 22),
          }}
        >
          ✓ agent claim confirmed on video
        </div>

        <div
          style={{
            marginTop: 30,
            marginLeft: 6,
            fontFamily: FONT.mono,
            fontSize: 19,
            letterSpacing: '0.04em',
            color: COLORS.dim,
            ...riseIn(frame, fps, 62, 16),
          }}
        >
          step-5 · real judge · {(attempt.judgeApiLatencyMs / 1000).toFixed(1)} s · run {runData.runId}
        </div>
      </div>

      {/* verdict panel */}
      <div
        style={{
          position: 'absolute',
          left: 922,
          top: 96,
          width: 896,
          padding: '24px 26px 22px',
          borderRadius: 28,
          background: 'rgba(9,16,28,0.84)',
          border: '1px solid rgba(255,255,255,0.10)',
          boxShadow: '0 40px 110px rgba(0,0,0,0.55), 0 0 80px rgba(16,185,129,0.10), inset 0 1px 0 rgba(255,255,255,0.06)',
          opacity: Math.min(1, panelIn * 1.6),
          transform: `translateY(${(1 - panelIn) * 40}px)`,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '2px 8px 16px',
          }}
        >
          <span style={{ fontFamily: FONT.mono, fontWeight: 700, fontSize: 20, letterSpacing: '0.18em', color: COLORS.muted }}>
            CLAIM VERDICTS
          </span>
          <span style={{ fontFamily: FONT.mono, fontSize: 19, color: COLORS.dim, letterSpacing: '0.04em' }}>
            7 claims · step-5
          </span>
        </div>

        <VerdictRows claims={attempt.claims as ClaimRow[]} frame={frame} fps={fps} startFrame={16} step={6} highlightId={null} />

        <div
          style={{
            marginTop: 14,
            padding: '18px 20px',
            borderRadius: 16,
            background: 'rgba(16,185,129,0.10)',
            border: '1px solid rgba(52,211,153,0.34)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            opacity: Math.min(1, footerIn * 1.6),
            transform: `translateY(${(1 - footerIn) * 26}px)`,
          }}
        >
          <div>
            <div style={{ fontFamily: FONT.sans, fontWeight: 700, fontSize: 28, color: COLORS.white, letterSpacing: '-0.02em' }}>
              Every claim verified on video.
            </div>
            <div style={{ marginTop: 5, fontFamily: FONT.mono, fontSize: 18, color: COLORS.greenSoft, letterSpacing: '0.03em' }}>
              {attempt.evidence.pageErrorCount} page errors · {attempt.evidence.deadClickCount} dead clicks · 15 keyframes
            </div>
          </div>
          <div
            style={{
              fontFamily: FONT.mono,
              fontWeight: 700,
              fontSize: 20,
              padding: '9px 16px',
              borderRadius: 999,
              color: COLORS.greenBright,
              background: 'rgba(16,185,129,0.16)',
              border: '1px solid rgba(52,211,153,0.5)',
              whiteSpace: 'nowrap',
            }}
          >
            ✓ PASS
          </div>
        </div>
      </div>

      <AbsoluteFill
        style={{
          pointerEvents: 'none',
          background: 'radial-gradient(ellipse 80% 80% at 45% 45%, transparent 55%, rgba(6,95,70,0.22) 100%)',
          opacity: fade(frame, 0, 18),
        }}
      />
    </AbsoluteFill>
  );
};
