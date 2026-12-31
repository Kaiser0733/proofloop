import React from 'react';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { COLORS, FONT } from '../timeline';
import { fade, riseIn, slideIn, sp } from '../anim';
import runData from '../generated/run-data.json';

const attempt = runData.attempts[0];
const c1 = attempt.claims.find((c) => c.id === 'C1')!;
const fixFull = c1.fixInstruction || '';
const fixExcerpt = (() => {
  const start = fixFull.indexOf('After a successful');
  const end = fixFull.indexOf('/dashboard');
  if (start >= 0 && end > start) return fixFull.slice(start, end + '/dashboard'.length);
  return fixFull;
})();
const fixVerify = (() => {
  const i = fixFull.indexOf('verify the URL becomes');
  return i >= 0 ? fixFull.slice(i) : '';
})();
const errText = attempt.evidence.consoleErrors.find((e) => e.text.includes('TypeError'))?.text.split('\n')[0] || '';
const errLoc = /app\.js:\d+:\d+/.exec(attempt.evidence.consoleErrors.find((e) => e.text.includes('TypeError'))?.text || '')?.[0] || 'app.js:121:38';

const STEPS = [
  { n: '01', label: 'Verdict', detail: 'FAIL · C1', color: COLORS.redSoft, border: 'rgba(244,63,94,0.4)', bg: 'rgba(244,63,94,0.09)' },
  { n: '02', label: 'Fix instruction', detail: 'fix-instruction.md', color: COLORS.amberSoft, border: 'rgba(245,158,11,0.4)', bg: 'rgba(245,158,11,0.09)' },
  { n: '03', label: 'Re-record', detail: 'attempt 2', color: COLORS.greenBright, border: 'rgba(52,211,153,0.4)', bg: 'rgba(16,185,129,0.09)' },
];

export const Fix: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const locSpring = sp(frame, fps, 4, { damping: 13, stiffness: 170, mass: 0.8 });
  const cardIn = sp(frame, fps, 28, { damping: 16, stiffness: 130, mass: 0.8 });
  const footerIn = sp(frame, fps, 112, { damping: 16, stiffness: 140, mass: 0.7 });

  return (
    <AbsoluteFill>
      {/* label */}
      <div
        style={{
          position: 'absolute',
          left: 112,
          top: 118,
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          fontFamily: FONT.mono,
          fontWeight: 700,
          fontSize: 25,
          letterSpacing: '0.2em',
          color: COLORS.amberSoft,
          ...riseIn(frame, fps, 0, 18),
        }}
      >
        <span style={{ width: 11, height: 11, borderRadius: '50%', background: COLORS.amber, boxShadow: `0 0 14px ${COLORS.amber}` }} />
        FIX INSTRUCTION
        <span style={{ color: COLORS.dim, letterSpacing: '0.08em' }}>→ CODING AGENT</span>
      </div>

      {/* big code location */}
      <div style={{ position: 'absolute', left: 104, top: 158 }}>
        <div
          style={{
            fontFamily: FONT.mono,
            fontWeight: 800,
            fontSize: 128,
            lineHeight: 1.05,
            letterSpacing: '-0.045em',
            color: COLORS.amberSoft,
            textShadow: '0 0 54px rgba(245,158,11,0.28)',
            opacity: frame >= 4 ? Math.min(1, locSpring * 2.2) : 0,
            transform: `translateY(${(1 - locSpring) * 42}px) scale(${1.12 - 0.12 * locSpring})`,
            transformOrigin: 'left center',
            whiteSpace: 'nowrap',
          }}
        >
          {errLoc.replace(/:\d+$/, '')}
        </div>
      </div>
      <div
        style={{
          position: 'absolute',
          right: 112,
          top: 192,
          fontFamily: FONT.mono,
          fontSize: 22,
          fontWeight: 700,
          color: COLORS.redSoft,
          padding: '10px 18px',
          borderRadius: 999,
          background: 'rgba(244,63,94,0.12)',
          border: '1px solid rgba(244,63,94,0.4)',
          ...riseIn(frame, fps, 50, 16),
        }}
      >
        C1 · FAIL · video 00:06
      </div>

      {/* real error line */}
      <div
        style={{
          position: 'absolute',
          left: 112,
          top: 348,
          fontFamily: FONT.mono,
          fontSize: 32,
          lineHeight: 1.35,
          color: '#FFD9DD',
          letterSpacing: '-0.01em',
          ...riseIn(frame, fps, 12, 20),
        }}
      >
        {errText}
      </div>

      {/* required fix card */}
      <div
        style={{
          position: 'absolute',
          left: 108,
          top: 448,
          width: 1124,
          height: 332,
          padding: '28px 34px',
          borderRadius: 26,
          background: 'linear-gradient(160deg, rgba(36,25,8,0.82) 0%, rgba(12,16,32,0.9) 100%)',
          border: '1px solid rgba(245,158,11,0.34)',
          boxShadow: '0 30px 80px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.06)',
          opacity: Math.min(1, cardIn * 1.6),
          transform: `translateY(${(1 - cardIn) * 40}px)`,
          boxSizing: 'border-box',
        }}
      >
        <div
          style={{
            fontFamily: FONT.mono,
            fontWeight: 700,
            fontSize: 19,
            letterSpacing: '0.14em',
            color: COLORS.amberSoft,
            marginBottom: 16,
          }}
        >
          {fixExcerpt ? 'REQUIRED FIX' : 'REQUIRED FIX'}
          <span style={{ color: COLORS.dim, fontWeight: 500, letterSpacing: '0.02em', marginLeft: 14 }}>
            runs/demo/attempt-1/fix-instruction.md
          </span>
        </div>
        <div
          style={{
            fontFamily: FONT.sans,
            fontWeight: 600,
            fontSize: 36,
            lineHeight: 1.38,
            letterSpacing: '-0.02em',
            color: COLORS.white,
          }}
        >
          After a successful{' '}
          <span style={{ fontFamily: FONT.mono, fontSize: 32, color: COLORS.indigoLight }}>/api/login</span> response,{' '}
          <span style={{ color: COLORS.amberSoft }}>persist the authenticated session</span> and navigate to{' '}
          <span style={{ fontFamily: FONT.mono, fontSize: 33, color: COLORS.greenBright }}>/dashboard</span>.
        </div>
        {fixVerify ? (
          <div
            style={{
              marginTop: 16,
              paddingLeft: 18,
              borderLeft: `3px solid rgba(245,158,11,0.5)`,
              fontFamily: FONT.sans,
              fontWeight: 500,
              fontSize: 25,
              lineHeight: 1.4,
              color: COLORS.muted,
            }}
          >
            …{fixVerify}
          </div>
        ) : null}
      </div>

      {/* fix loop pipeline */}
      <div
        style={{
          position: 'absolute',
          left: 1268,
          top: 448,
          width: 544,
          height: 332,
          padding: '24px 26px',
          borderRadius: 26,
          background: 'rgba(9,14,28,0.82)',
          border: '1px solid rgba(255,255,255,0.10)',
          boxShadow: '0 30px 80px rgba(0,0,0,0.45)',
          boxSizing: 'border-box',
          ...slideIn(frame, fps, 40, 50),
        }}
      >
        <div style={{ fontFamily: FONT.mono, fontWeight: 700, fontSize: 18, letterSpacing: '0.16em', color: COLORS.muted, marginBottom: 14 }}>
          FIX LOOP
        </div>
        <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div
            style={{
              position: 'absolute',
              left: 27,
              top: 33,
              width: 2,
              height: 176 * fade(frame, 84, 112),
              background: `linear-gradient(180deg, ${COLORS.red} 0%, ${COLORS.amber} 50%, ${COLORS.greenBright} 100%)`,
              opacity: 0.6,
            }}
          />
          {STEPS.map((step, i) => {
            const s = sp(frame, fps, 84 + i * 9, { damping: 15, stiffness: 150, mass: 0.7 });
            return (
              <div
                key={step.n}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 16,
                  padding: '12px 14px 12px 12px',
                  borderRadius: 16,
                  background: step.bg,
                  border: `1px solid ${step.border}`,
                  opacity: Math.min(1, s * 1.7),
                  transform: `translateX(${(1 - s) * 26}px)`,
                }}
              >
                <div
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: '50%',
                    background: '#0B1222',
                    border: `1.5px solid ${step.border}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontFamily: FONT.mono,
                    fontSize: 14,
                    fontWeight: 700,
                    color: step.color,
                    flexShrink: 0,
                  }}
                >
                  {step.n}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontFamily: FONT.sans, fontWeight: 600, fontSize: 24, color: COLORS.white, lineHeight: 1.1 }}>
                    {step.label}
                  </span>
                  <span style={{ fontFamily: FONT.mono, fontSize: 17, color: step.color, lineHeight: 1.2 }}>{step.detail}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          left: 112,
          top: 826,
          display: 'flex',
          alignItems: 'center',
          gap: 14,
          fontFamily: FONT.mono,
          fontSize: 21,
          color: COLORS.muted,
          letterSpacing: '0.03em',
          opacity: Math.min(1, footerIn * 1.6),
          transform: `translateY(${(1 - footerIn) * 18}px)`,
        }}
      >
        <span style={{ width: 9, height: 9, borderRadius: '50%', background: COLORS.amber }} />
        max {runData.maxLoops} verification attempts · re-run the exact same scenario · pass ends the loop
      </div>
    </AbsoluteFill>
  );
};
