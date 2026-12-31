import React from 'react';
import {
  AbsoluteFill,
  Img,
  OffthreadVideo,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { COLORS, FONT } from '../timeline';
import { fade, pulse, riseIn, slideIn, sp } from '../anim';
import { FootageWindow } from '../components/FootageWindow';
import runData from '../generated/run-data.json';

const attempt2 = runData.attempts[1];
const check = attempt2.evidence.checks.find((c) => c.name === 'no-horizontal-overflow');
const c7 = attempt2.claims.find((c) => c.id === 'C7')!;

const BALANCE_DESKTOP = { left: '9.84%', top: '32.5%', width: '25.94%', height: '18.33%' };
const SIGNOUT_BOX = { left: '90.23%', top: '1.8%', width: '6.56%', height: '5.56%' };

const zoomAmount = (frame: number, fps: number, inAt: number, target: number) => {
  const s = sp(frame, fps, inAt, { damping: 18, stiffness: 115, mass: 0.7 });
  return Math.max(1, Math.min(target, 1 + (target - 1) * s));
};

const GreenRing: React.FC<{ box: { left: string; top: string; width: string; height: string }; opacity: number; frame: number }> = ({
  box,
  opacity,
  frame,
}) => (
  <div
    style={{
      position: 'absolute',
      left: box.left,
      top: box.top,
      width: box.width,
      height: box.height,
      borderRadius: 14,
      border: '3px solid #34D399',
      boxShadow: `0 0 0 1.5px rgba(52,211,153,0.3), 0 0 ${24 + pulse(frame, 28) * 22}px rgba(16,185,129,0.75), inset 0 0 14px rgba(16,185,129,0.2)`,
      opacity,
      pointerEvents: 'none',
    }}
  />
);

const CaptionPill: React.FC<{
  frame: number;
  fps: number;
  inAt: number;
  outAt: number;
  dot: string;
  text: string;
}> = ({ frame, fps, inAt, outAt, dot, text }) => {
  const s = sp(frame, fps, inAt, { damping: 16, stiffness: 150, mass: 0.7 });
  const outS = sp(frame, fps, outAt, { damping: 20, stiffness: 150, mass: 0.6 });
  return (
    <div
      style={{
        position: 'absolute',
        right: 26,
        bottom: 26,
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        padding: '16px 26px',
        borderRadius: 18,
        background: 'rgba(5,7,14,0.86)',
        border: `1.5px solid ${dot}66`,
        boxShadow: `0 14px 40px rgba(0,0,0,0.55), 0 0 30px ${dot}22`,
        opacity: Math.min(1, s * 1.6) * (1 - outS),
        transform: `translateY(${(1 - s) * 26}px) scale(${0.96 + 0.04 * s})`,
      }}
    >
      <span style={{ width: 13, height: 13, borderRadius: '50%', background: dot, boxShadow: `0 0 14px ${dot}` }} />
      <span style={{ fontFamily: FONT.sans, fontWeight: 600, fontSize: 29, color: COLORS.white }}>{text}</span>
    </div>
  );
};

const Beat1: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const zoom = zoomAmount(frame, fps, 42, 1.3);
  return (
    <FootageWindow
      title="Attempt 2 — raw recording"
      url="127.0.0.1:4173/login"
      meta="10 fps · 24.9 s"
      accent={COLORS.greenBright}
      glowStrength={0.24}
    >
      <div
        style={{
          position: 'absolute',
          inset: 0,
          transform: `scale(${zoom})`,
          transformOrigin: '25% 30%',
        }}
      >
        <OffthreadVideo
          src={staticFile('artifacts/attempt-2.mp4')}
          trimBefore={153}
          durationInFrames={102}
          muted
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
        <GreenRing box={BALANCE_DESKTOP} opacity={fade(frame, 44, 54)} frame={frame} />
      </div>
      <CaptionPill
        frame={frame}
        fps={fps}
        inAt={44}
        outAt={104}
        dot={COLORS.greenBright}
        text="Signed in → /dashboard."
      />
    </FootageWindow>
  );
};

const Beat2: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <FootageWindow
      title="Attempt 2 — raw recording"
      url={frame < 14 ? '127.0.0.1:4173/dashboard' : '127.0.0.1:4173/login'}
      meta="10 fps · 24.9 s"
      accent={COLORS.greenBright}
      glowStrength={0.24}
    >
      <div style={{ position: 'absolute', inset: 0 }}>
        <OffthreadVideo
          src={staticFile('artifacts/attempt-2.mp4')}
          trimBefore={252}
          durationInFrames={72}
          muted
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
        <div
          style={{
            position: 'absolute',
            left: SIGNOUT_BOX.left,
            top: SIGNOUT_BOX.top,
            width: SIGNOUT_BOX.width,
            height: SIGNOUT_BOX.height,
            borderRadius: 12,
            border: '3px solid #34D399',
            boxShadow: `0 0 0 1.5px rgba(52,211,153,0.3), 0 0 ${24 + pulse(frame, 24) * 20}px rgba(16,185,129,0.75)`,
            opacity: interpolate(frame, [1, 5, 13, 17], [0, 1, 1, 0], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            }),
          }}
        />
      </div>
      <CaptionPill
        frame={frame}
        fps={fps}
        inAt={2}
        outAt={66}
        dot={COLORS.greenBright}
        text="Sign out → /login."
      />
    </FootageWindow>
  );
};

const PHONE_INNER_W = 392;
const PHONE_INNER_H = 850;
const SRC_SCALE = PHONE_INNER_H / 720; // 1.18056
const VIDEO_W = 1280 * SRC_SCALE;
const VIDEO_LEFT = -472 * SRC_SCALE;

const PhoneScreen: React.FC<{ frame: number }> = ({ frame }) => {
  const inVideo = frame < 108;
  return (
    <div
      style={{
        position: 'relative',
        width: PHONE_INNER_W,
        height: PHONE_INNER_H,
        borderRadius: 48,
        overflow: 'hidden',
        background: '#000',
      }}
    >
      {inVideo ? (
        <Sequence from={0} durationInFrames={108}>
          <OffthreadVideo
            src={staticFile('artifacts/attempt-2.mp4')}
            trimBefore={645}
            durationInFrames={108}
            muted
            style={{
              position: 'absolute',
              width: VIDEO_W,
              height: PHONE_INNER_H,
              left: VIDEO_LEFT,
              top: 0,
              maxWidth: 'none',
              display: 'block',
            }}
          />
        </Sequence>
      ) : (
        <>
          <Img
            src={staticFile('artifacts/shots/a2-15-mobile-dashboard.jpg')}
            style={{
              position: 'absolute',
              width: PHONE_INNER_W,
              height: PHONE_INNER_H,
              left: 0,
              top: 0,
              display: 'block',
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: '4.1%',
              top: '29.27%',
              width: '91.3%',
              height: '14.45%',
              borderRadius: 12,
              border: '3px solid #34D399',
              boxShadow: `0 0 0 1.5px rgba(52,211,153,0.3), 0 0 ${22 + pulse(frame, 26) * 22}px rgba(16,185,129,0.8)`,
              opacity: fade(frame, 110, 122),
            }}
          />
        </>
      )}
    </div>
  );
};

const Beat3: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const phoneIn = spring({ frame, fps, config: { damping: 17, stiffness: 110, mass: 0.9 } });
  const badge = spring({ frame: Math.max(0, frame - 114), fps, config: { damping: 11, stiffness: 180, mass: 0.6 } });
  const ringPulse = 0.6 + 0.4 * pulse(frame, 30);

  return (
    <AbsoluteFill>
      {/* left copy */}
      <div style={{ position: 'absolute', left: 112, top: 168, width: 1080 }}>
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
            ...riseIn(frame, fps, 2, 18),
          }}
        >
          <span style={{ width: 11, height: 11, borderRadius: '50%', background: COLORS.greenBright, boxShadow: `0 0 14px ${COLORS.greenBright}` }} />
          ATTEMPT 2 · PHONE VIEWPORT
        </div>

        <div style={{ marginTop: 14, marginLeft: -6 }}>
          <div
            style={{
              fontFamily: FONT.display,
              fontWeight: 700,
              fontSize: 204,
              lineHeight: 0.95,
              letterSpacing: '-0.05em',
              color: COLORS.white,
              ...riseIn(frame, fps, 8, 46, { damping: 15, stiffness: 130 }),
            }}
          >
            Mobile
          </div>
          <div
            style={{
              fontFamily: FONT.display,
              fontWeight: 700,
              fontSize: 204,
              lineHeight: 0.95,
              letterSpacing: '-0.05em',
              background: 'linear-gradient(100deg, #A7F3D0 0%, #34D399 48%, #10B981 100%)',
              WebkitBackgroundClip: 'text',
              backgroundClip: 'text',
              color: 'transparent',
              filter: 'drop-shadow(0 14px 44px rgba(16,185,129,0.3))',
              ...riseIn(frame, fps, 16, 46, { damping: 15, stiffness: 130 }),
            }}
          >
            works.
          </div>
        </div>

        <div style={{ marginTop: 46, display: 'flex', flexDirection: 'column', gap: 18 }}>
          {[
            { text: 'No horizontal overflow', detail: check ? check.detail.replace('viewport=390x844, ', '') : 'scrollWidth=390, innerWidth=390' },
            { text: 'Sign in lands on the dashboard', detail: 'Welcome back, Demo User · $4,250.00' },
            { text: `C7 PASS · ${c7.timestamps.join('  ')}`, detail: null },
          ].map((row, i) => {
            const s = sp(frame, fps, 64 + i * 8, { damping: 15, stiffness: 150, mass: 0.7 });
            return (
              <div
                key={row.text}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 18,
                  opacity: Math.min(1, s * 1.7),
                  transform: `translateX(${(1 - s) * 34}px)`,
                }}
              >
                <div
                  style={{
                    width: 46,
                    height: 46,
                    borderRadius: '50%',
                    background: 'rgba(16,185,129,0.16)',
                    border: '1.5px solid rgba(52,211,153,0.55)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: COLORS.greenBright,
                    fontSize: 25,
                    fontWeight: 700,
                    flexShrink: 0,
                    boxShadow: '0 0 20px rgba(16,185,129,0.18)',
                  }}
                >
                  ✓
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontFamily: FONT.sans, fontWeight: 600, fontSize: 33, color: COLORS.white, letterSpacing: '-0.015em' }}>
                    {row.text}
                  </span>
                  {row.detail ? (
                    <span style={{ fontFamily: FONT.mono, fontSize: 21, color: COLORS.muted }}>{row.detail}</span>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>

        <div
          style={{
            marginTop: 34,
            fontFamily: FONT.mono,
            fontSize: 19,
            color: COLORS.dim,
            letterSpacing: '0.03em',
            ...riseIn(frame, fps, 96, 16),
          }}
        >
          real recording · runs/demo/attempt-2 · 390 × 844 viewport
        </div>
      </div>

      {/* phone */}
      <div
        style={{
          position: 'absolute',
          left: 1376,
          top: 104,
          opacity: Math.min(1, phoneIn * 1.6),
          transform: `translateX(${(1 - phoneIn) * 90}px) scale(${0.95 + 0.05 * phoneIn})`,
          transformOrigin: 'center bottom',
        }}
      >
        <div
          style={{
            width: 408,
            height: 866,
            padding: 8,
            borderRadius: 56,
            background: 'linear-gradient(160deg, #1D2740 0%, #0A1020 55%, #060A14 100%)',
            border: '1.5px solid rgba(255,255,255,0.18)',
            boxShadow: `0 44px 110px rgba(0,0,0,0.65), 0 0 ${56 + ringPulse * 24}px rgba(16,185,129,0.22)`,
            boxSizing: 'border-box',
          }}
        >
          <PhoneScreen frame={frame} />
        </div>

        {/* floating check badge */}
        <div
          style={{
            position: 'absolute',
            right: -24,
            top: 64,
            width: 78,
            height: 78,
            borderRadius: '50%',
            background: `linear-gradient(150deg, ${COLORS.greenBright}, ${COLORS.green})`,
            border: '4px solid #05070E',
            boxShadow: `0 0 34px rgba(16,185,129,0.55)`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#03150F',
            fontSize: 42,
            fontWeight: 800,
            opacity: frame >= 114 ? Math.min(1, badge * 2.2) : 0,
            transform: `scale(${0.3 + 0.7 * badge}) rotate(${(1 - badge) * -25}deg)`,
          }}
        >
          ✓
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const Attempt2: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const entrance = sp(frame, fps, 0, { damping: 20, stiffness: 130, mass: 0.7 });
  return (
    <AbsoluteFill>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          opacity: Math.min(1, entrance * 1.6),
          transform: `translateY(${(1 - entrance) * 22}px) scale(${0.985 + 0.015 * entrance})`,
        }}
      >
        <Sequence from={0} durationInFrames={102}>
          <Beat1 />
        </Sequence>
        <Sequence from={102} durationInFrames={72}>
          <Beat2 />
        </Sequence>
        <Sequence from={174} durationInFrames={162}>
          <Beat3 />
        </Sequence>
      </div>
    </AbsoluteFill>
  );
};
