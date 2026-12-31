import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { COLORS, FONT } from '../timeline';
import { fade, riseIn, sp } from '../anim';
import runData from '../generated/run-data.json';

const RECEIPT_W = 1020;
const RECEIPT_VIEW_H = 804;
const RECEIPT_SCALE = RECEIPT_W / 1440;
const RECEIPT_FULL_H = 9447 * RECEIPT_SCALE;

export const Receipt: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const winIn = sp(frame, fps, 6, { damping: 18, stiffness: 115, mass: 0.9 });
  const chipIn = sp(frame, fps, 78, { damping: 12, stiffness: 170, mass: 0.65 });

  const scrollSource = interpolate(
    frame,
    [0, 34, 96, 102, 158, 164, 214, 234],
    [0, 0, 1140, 1140, 1980, 1980, 2640, 2700],
    {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
      easing: Easing.inOut(Easing.cubic),
    },
  );
  const imgTop = -scrollSource * RECEIPT_SCALE;

  return (
    <AbsoluteFill>
      {/* left copy */}
      <div style={{ position: 'absolute', left: 106, top: 162, width: 690 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            fontFamily: FONT.mono,
            fontWeight: 700,
            fontSize: 24,
            letterSpacing: '0.2em',
            color: COLORS.indigoLight,
            ...riseIn(frame, fps, 0, 18),
          }}
        >
          <span style={{ width: 11, height: 11, borderRadius: '50%', background: COLORS.indigoLight, boxShadow: `0 0 14px ${COLORS.indigoLight}` }} />
          SHAREABLE RECEIPT
        </div>
        <div
          style={{
            marginTop: 8,
            marginLeft: -8,
            fontFamily: FONT.display,
            fontWeight: 700,
            fontSize: 186,
            lineHeight: 0.98,
            letterSpacing: '-0.055em',
            color: COLORS.white,
            ...riseIn(frame, fps, 6, 52, { damping: 15, stiffness: 120, mass: 0.9 }),
          }}
        >
          Receipt.
        </div>
        <div style={{ marginTop: 34, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div
            style={{
              fontFamily: FONT.sans,
              fontWeight: 600,
              fontSize: 58,
              lineHeight: 1.16,
              letterSpacing: '-0.03em',
              color: COLORS.white,
              ...riseIn(frame, fps, 22, 34),
            }}
          >
            Every claim.
          </div>
          <div
            style={{
              fontFamily: FONT.sans,
              fontWeight: 600,
              fontSize: 58,
              lineHeight: 1.16,
              letterSpacing: '-0.03em',
              color: COLORS.indigoLight,
              ...riseIn(frame, fps, 32, 34),
            }}
          >
            Every timestamp.
          </div>
        </div>
        <div
          style={{
            marginTop: 38,
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            fontFamily: FONT.sans,
            fontWeight: 500,
            fontSize: 32,
            color: COLORS.soft,
            ...riseIn(frame, fps, 50, 24),
          }}
        >
          One static HTML file.
        </div>
        <div
          style={{
            marginTop: 16,
            padding: '12px 18px',
            borderRadius: 12,
            border: '1px solid rgba(255,255,255,0.12)',
            background: 'rgba(255,255,255,0.035)',
            display: 'inline-block',
            fontFamily: FONT.mono,
            fontSize: 21,
            color: COLORS.muted,
            ...riseIn(frame, fps, 62, 20),
          }}
        >
          runs/demo/final-receipt/index.html
        </div>
        <div
          style={{
            marginTop: 30,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            opacity: fade(frame, 76, 96),
            transform: `translateY(${interpolate(frame, [76, 96], [14, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })}px)`,
          }}
        >
          {runData.attempts[1].claims.map((c, i) => (
            <div
              key={c.id}
              style={{
                width: 42,
                height: 42,
                borderRadius: '50%',
                background: 'rgba(16,185,129,0.16)',
                border: '1.5px solid rgba(52,211,153,0.55)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: COLORS.greenBright,
                fontSize: 22,
                fontWeight: 700,
                boxShadow: '0 0 16px rgba(16,185,129,0.16)',
                transform: `scale(${0.8 + 0.2 * sp(frame, fps, 76 + i * 3, { damping: 12, stiffness: 180 })})`,
              }}
            >
              ✓
            </div>
          ))}
          <span style={{ marginLeft: 10, fontFamily: FONT.mono, fontSize: 22, fontWeight: 700, color: COLORS.greenSoft }}>
            7 / 7
          </span>
        </div>
        <div
          style={{
            marginTop: 34,
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            ...riseIn(frame, fps, 88, 18),
          }}
        >
          <span
            style={{
              fontFamily: FONT.mono,
              fontWeight: 700,
              fontSize: 19,
              letterSpacing: '0.08em',
              padding: '10px 18px',
              whiteSpace: 'nowrap',
              borderRadius: 999,
              color: COLORS.greenSoft,
              background: 'rgba(16,185,129,0.12)',
              border: '1px solid rgba(52,211,153,0.42)',
            }}
          >
            ✓ REAL STEP 5 VERDICT
          </span>
          <span style={{ fontFamily: FONT.mono, fontSize: 20, color: COLORS.dim, letterSpacing: '0.03em' }}>
            no mock data
          </span>
        </div>
      </div>

      {/* browser window with real receipt */}
      <div
        style={{
          position: 'absolute',
          left: 812,
          top: 112,
          width: RECEIPT_W,
          height: RECEIPT_VIEW_H + 46,
          borderRadius: 24,
          overflow: 'hidden',
          background: '#F4F6FB',
          border: '1.5px solid rgba(255,255,255,0.16)',
          boxShadow: `0 44px 120px rgba(0,0,0,0.6), 0 0 90px rgba(99,102,241,0.22)`,
          opacity: Math.min(1, winIn * 1.8),
          transform: `translateY(${(1 - winIn) * 54}px) scale(${0.96 + 0.04 * winIn})`,
          transformOrigin: 'center center',
        }}
      >
        {/* chrome */}
        <div
          style={{
            height: 46,
            background: 'linear-gradient(180deg, #111A30 0%, #0B1222 100%)',
            borderBottom: '1px solid rgba(255,255,255,0.08)',
            display: 'flex',
            alignItems: 'center',
            padding: '0 20px',
            position: 'relative',
          }}
        >
          <div style={{ display: 'flex', gap: 9, marginRight: 20 }}>
            {['#FF5F57', '#FEBC2E', '#28C840'].map((c) => (
              <div key={c} style={{ width: 13, height: 13, borderRadius: '50%', background: c, opacity: 0.85 }} />
            ))}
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
              whiteSpace: 'nowrap',
            }}
          >
            <span style={{ width: 8, height: 8, borderRadius: '50%', border: '1.5px solid #6EE7B7' }} />
            runs/demo/final-receipt/index.html
          </div>
          <div style={{ marginLeft: 'auto', fontFamily: FONT.mono, fontSize: 15, color: COLORS.dim }}>real receipt · PASS</div>
        </div>
        {/* viewport */}
        <div style={{ position: 'relative', width: RECEIPT_W, height: RECEIPT_VIEW_H, overflow: 'hidden', background: '#F4F6FB' }}>
          <Img
            src={staticFile('artifacts/receipt-full.png')}
            style={{
              position: 'absolute',
              left: 0,
              top: imgTop,
              width: RECEIPT_W,
              height: RECEIPT_FULL_H,
              maxWidth: 'none',
              display: 'block',
            }}
          />
          {/* soft top/bottom fade so crops breathe */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'linear-gradient(180deg, rgba(244,246,251,0.0) 0%, transparent 8%, transparent 92%, rgba(244,246,251,0.35) 100%)',
              pointerEvents: 'none',
            }}
          />
        </div>
      </div>

    </AbsoluteFill>
  );
};
