import React from 'react';
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { COLORS, FONT } from '../timeline';
import { fade, riseIn, slideIn, sp } from '../anim';
import { VerdictRows } from '../components/VerdictRows';
import type { ClaimRow } from '../verdict';
import runData from '../generated/run-data.json';

const attempt = runData.attempts[0];

export const VerdictFail: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const slam = spring({
    frame: Math.max(0, frame - 2),
    fps,
    config: { damping: 12, stiffness: 190, mass: 0.85 },
  });
  const shakeAmp = interpolate(frame, [2, 26], [14, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const shake = Math.sin(frame * 2.1) * shakeAmp;
  const passedCount = Math.round(
    interpolate(frame, [14, 44], [0, attempt.counts.pass], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
      easing: Easing.out(Easing.cubic),
    }),
  );
  const panelIn = sp(frame, fps, 10, { damping: 18, stiffness: 120, mass: 0.8 });
  const footerIn = sp(frame, fps, 102, { damping: 16, stiffness: 140, mass: 0.7 });
  const c1 = attempt.claims.find((c) => c.id === 'C1')!;
  const errText = attempt.evidence.consoleErrors.find((e) => e.text.includes('TypeError'))?.text.split('\n')[0] || '';
  const errLoc = /app\.js:\d+:\d+/.exec(attempt.evidence.consoleErrors.find((e) => e.text.includes('TypeError'))?.text || '')?.[0] || 'app.js:121:38';

  return (
    <AbsoluteFill>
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
            color: COLORS.redSoft,
            ...riseIn(frame, fps, 0, 18),
          }}
        >
          <span style={{ width: 11, height: 11, borderRadius: '50%', background: COLORS.red, boxShadow: `0 0 14px ${COLORS.red}` }} />
          STEP 5 VERDICT · ATTEMPT 1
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
            background: 'linear-gradient(180deg, #FDA4AF 0%, #F43F5E 44%, #9F1239 100%)',
            WebkitBackgroundClip: 'text',
            backgroundClip: 'text',
            color: 'transparent',
            filter: 'drop-shadow(0 18px 60px rgba(244,63,94,0.35))',
            opacity: frame >= 2 ? Math.min(1, slam * 2.4) : 0,
            transform: `translateY(${(1 - slam) * 44}px) translateX(${shake}px) scale(${1.28 - 0.28 * slam})`,
            transformOrigin: 'left center',
          }}
        >
          FAIL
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
            { label: `FAIL ${attempt.counts.fail}`, color: COLORS.redSoft, border: 'rgba(244,63,94,0.45)', bg: 'rgba(244,63,94,0.12)' },
            { label: `UNVERIFIED ${attempt.counts.unverified}`, color: COLORS.amberSoft, border: 'rgba(245,158,11,0.45)', bg: 'rgba(245,158,11,0.12)' },
            { label: `PASS ${attempt.counts.pass}`, color: COLORS.greenSoft, border: 'rgba(52,211,153,0.45)', bg: 'rgba(16,185,129,0.12)' },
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
            background: 'rgba(244,63,94,0.10)',
            border: '1px solid rgba(244,63,94,0.35)',
            fontFamily: FONT.sans,
            fontWeight: 600,
            fontSize: 26,
            color: COLORS.redSoft,
            ...riseIn(frame, fps, 48, 22),
          }}
        >
          ✕ agent claim contradicted on video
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
          background: 'rgba(9,14,28,0.82)',
          border: '1px solid rgba(255,255,255,0.10)',
          boxShadow: '0 40px 110px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.06)',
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

        <VerdictRows
          claims={attempt.claims as ClaimRow[]}
          frame={frame}
          fps={fps}
          startFrame={16}
          step={6}
          highlightId="C1"
          highlightFrame={100}
          highlightColor={COLORS.red}
        />

        <div
          style={{
            marginTop: 12,
            padding: '16px 18px 17px',
            borderRadius: 16,
            background: 'rgba(244,63,94,0.09)',
            border: '1px solid rgba(244,63,94,0.32)',
            opacity: Math.min(1, footerIn * 1.6),
            transform: `translateY(${(1 - footerIn) * 26}px)`,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ fontFamily: FONT.mono, fontWeight: 700, fontSize: 18, letterSpacing: '0.12em', color: COLORS.redSoft }}>
              C1 · FAIL · VIDEO {c1.timestamps[0]}
            </span>
            <span style={{ fontFamily: FONT.mono, fontSize: 18, color: COLORS.dim }}>{errLoc}</span>
          </div>
          <div style={{ fontFamily: FONT.mono, fontSize: 20, lineHeight: 1.45, color: '#FFE4E6' }}>{errText}</div>
        </div>
      </div>

      <AbsoluteFill
        style={{
          pointerEvents: 'none',
          background: 'radial-gradient(ellipse 80% 80% at 45% 45%, transparent 52%, rgba(190,18,60,0.22) 100%)',
          opacity: fade(frame, 0, 18),
        }}
      />
    </AbsoluteFill>
  );
};
