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
import { FootageWindow, WIN } from '../components/FootageWindow';
import runData from '../generated/run-data.json';

const attempt1 = runData.attempts[0];
const consoleErr =
  attempt1.evidence.consoleErrors.find((e) => e.text.includes('TypeError')) ||
  attempt1.evidence.consoleErrors[0];
const errFirstLine = consoleErr ? consoleErr.text.split('\n')[0] : '';
const errLoc = (() => {
  const m = /app\.js:\d+:\d+/.exec(consoleErr?.text || '');
  return m ? m[0] : 'app.js:121:38';
})();
const okPost =
  attempt1.evidence.loginPosts.find((p) => p.status === 200) || attempt1.evidence.loginPosts[0];

const TOAST_DESKTOP = { left: '37.66%', top: '2.78%', width: '24.69%', height: '6.39%' };
const TOAST_MOBILE = { left: '43.44%', top: '2.5%', width: '12.97%', height: '10%' };
const RING_DESKTOP = { left: '36.3%', top: '1.7%', width: '27.4%', height: '8.6%' };
const RING_MOBILE = { left: '42.0%', top: '1.3%', width: '15.8%', height: '12.4%' };

const zoomAmount = (
  frame: number,
  fps: number,
  inAt: number,
  outAt: number | null,
  target: number,
) => {
  const sIn = sp(frame, fps, inAt, { damping: 18, stiffness: 115, mass: 0.7 });
  const sOut = outAt === null ? 0 : sp(frame, fps, outAt, { damping: 18, stiffness: 115, mass: 0.7 });
  return Math.max(1, Math.min(target, 1 + (target - 1) * sIn - (target - 1) * sOut));
};

const ToastRing: React.FC<{ box: { left: string; top: string; width: string; height: string }; frame: number; inAt: number; outAt: number }> = ({
  box,
  frame,
  inAt,
  outAt,
}) => {
  const opacity = interpolate(frame, [inAt, inAt + 6, outAt - 6, outAt], [0, 1, 1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const pulseGlow = 0.55 + 0.45 * pulse(frame, 26);
  return (
    <div
      style={{
        position: 'absolute',
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
        borderRadius: 12,
        border: '3px solid #FF4D6D',
        boxShadow: `0 0 0 1.5px rgba(255,77,109,0.35), 0 0 ${22 + pulseGlow * 26}px rgba(244,63,94,0.75), inset 0 0 16px rgba(244,63,94,0.25)`,
        opacity,
        pointerEvents: 'none',
      }}
    />
  );
};

const CaptionPill: React.FC<{
  frame: number;
  fps: number;
  inAt: number;
  outAt: number;
  dot: string;
  text: string;
  pos?: 'top' | 'bottom';
}> = ({ frame, fps, inAt, outAt, dot, text, pos = 'bottom' }) => {
  const s = sp(frame, fps, inAt, { damping: 16, stiffness: 150, mass: 0.7 });
  const outS = sp(frame, fps, outAt, { damping: 20, stiffness: 150, mass: 0.6 });
  const opacity = Math.min(1, s * 1.6) * (1 - outS);
  return (
    <div
      style={{
        position: 'absolute',
        right: 26,
        ...(pos === 'top' ? { top: 22 } : { bottom: 26 }),
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '14px 22px',
        borderRadius: 18,
        background: 'rgba(5,7,14,0.86)',
        border: `1.5px solid ${dot}66`,
        boxShadow: `0 14px 40px rgba(0,0,0,0.55), 0 0 30px ${dot}22`,
        opacity,
        transform: `translateY(${(1 - s) * 26}px) scale(${0.96 + 0.04 * s})`,
      }}
    >
      <span
        style={{
          width: 13,
          height: 13,
          borderRadius: '50%',
          background: dot,
          boxShadow: `0 0 14px ${dot}`,
        }}
      />
      <span style={{ fontFamily: FONT.sans, fontWeight: 600, fontSize: 26, color: COLORS.white, whiteSpace: 'nowrap' }}>{text}</span>
    </div>
  );
};

const VideoFrame: React.FC<{
  trim: number;
  dur: number;
  zoom: number;
  origin?: string;
  children?: React.ReactNode;
}> = ({ trim, dur, zoom, origin = '50% 3.5%', children }) => {
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        transform: `scale(${zoom})`,
        transformOrigin: origin,
      }}
    >
      <OffthreadVideo
        src={staticFile('artifacts/attempt-1.mp4')}
        trimBefore={trim}
        durationInFrames={dur}
        muted
        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
      />
      {children}
    </div>
  );
};

const Beat1: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const zoom = zoomAmount(frame, fps, 34, 78, 1.45);
  return (
    <FootageWindow
      title="Attempt 1 — raw recording"
      url="127.0.0.1:4173/login"
      meta="10 fps · 20.2 s"
      accent={COLORS.red}
      glowStrength={0.22}
    >
      <VideoFrame trim={156} dur={93} zoom={zoom}>
        <ToastRing box={RING_DESKTOP} frame={frame} inAt={34} outAt={86} />
      </VideoFrame>
      <CaptionPill
        frame={frame}
        fps={fps}
        inAt={34}
        outAt={82}
        dot={COLORS.red}
        text="Valid credentials → red toast."
        pos="top"
      />
    </FootageWindow>
  );
};

const Beat2: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const zoom = zoomAmount(frame, fps, 22, 58, 1.45);
  return (
    <FootageWindow
      title="Attempt 1 — raw recording"
      url="127.0.0.1:4173/login"
      meta="10 fps · 20.2 s"
      accent={COLORS.red}
      glowStrength={0.22}
    >
      <VideoFrame trim={429} dur={87} zoom={zoom}>
        <ToastRing box={RING_DESKTOP} frame={frame} inAt={22} outAt={68} />
      </VideoFrame>
      <CaptionPill
        frame={frame}
        fps={fps}
        inAt={24}
        outAt={70}
        dot={COLORS.red}
        text="Second try. Same toast."
        pos="top"
      />
    </FootageWindow>
  );
};

const Beat3: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const zoom = zoomAmount(frame, fps, 18, null, 1.78);
  return (
    <FootageWindow
      title="Attempt 1 — raw recording"
      url="127.0.0.1:4173/login"
      meta="390px phone viewport"
      accent={COLORS.red}
      glowStrength={0.22}
    >
      <VideoFrame trim={546} dur={60} zoom={zoom} origin="50% 3%">
        <ToastRing box={RING_MOBILE} frame={frame} inAt={19} outAt={64} />
      </VideoFrame>
      <CaptionPill
        frame={frame}
        fps={fps}
        inAt={21}
        outAt={62}
        dot={COLORS.red}
        text="390px phone. Same failure."
        pos="top"
      />
    </FootageWindow>
  );
};

const Beat4: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const shotIn = sp(frame, fps, 0, { damping: 16, stiffness: 120, mass: 0.8 });
  const ringPulse = 0.6 + 0.4 * pulse(frame, 28);

  return (
    <AbsoluteFill>
      {/* heading */}
      <div style={{ position: 'absolute', left: 112, top: 104 }}>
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
            ...riseIn(frame, fps, 2, 20),
          }}
        >
          <span style={{ width: 11, height: 11, borderRadius: '50%', background: COLORS.red, boxShadow: `0 0 14px ${COLORS.red}` }} />
          CAUGHT ON VIDEO
        </div>
        <div
          style={{
            marginTop: 10,
            fontFamily: FONT.display,
            fontWeight: 700,
            fontSize: 86,
            letterSpacing: '-0.04em',
            lineHeight: 1.05,
            color: COLORS.white,
            ...riseIn(frame, fps, 6, 34),
          }}
        >
          The video disagrees.
        </div>
      </div>

      {/* real keyframe screenshot with toast ring */}
      <div
        style={{
          position: 'absolute',
          left: 108,
          top: 286,
          width: 992,
          height: 558,
          borderRadius: 24,
          border: '1.5px solid rgba(255,255,255,0.16)',
          boxShadow: `0 36px 100px rgba(0,0,0,0.6), 0 0 80px rgba(244,63,94,0.16)`,
          overflow: 'hidden',
          opacity: Math.min(1, shotIn * 1.6),
          transform: `translateX(${(1 - shotIn) * -80}px) scale(${0.97 + 0.03 * shotIn})`,
          background: '#02040A',
        }}
      >
        <Img
          src={staticFile('artifacts/shots/a1-04-after-valid-login.jpg')}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
        <div
          style={{
            position: 'absolute',
            left: RING_DESKTOP.left,
            top: RING_DESKTOP.top,
            width: RING_DESKTOP.width,
            height: RING_DESKTOP.height,
            borderRadius: 14,
            border: '3px solid #FF4D6D',
            boxShadow: `0 0 0 1.5px rgba(255,77,109,0.35), 0 0 ${20 + ringPulse * 30}px rgba(244,63,94,0.8)`,
            opacity: fade(frame, 16, 26),
          }}
        />
      </div>
      <div
        style={{
          position: 'absolute',
          left: 114,
          top: 862,
          fontFamily: FONT.mono,
          fontSize: 19,
          color: COLORS.dim,
          letterSpacing: '0.02em',
          opacity: fade(frame, 20, 34),
        }}
      >
        real keyframe · runs/demo/attempt-1/screenshots/04-after-valid-login.jpg · 00:07.4
      </div>

      {/* evidence cards */}
      <div style={{ position: 'absolute', left: 1150, top: 286, width: 660 }}>
        <div
          style={{
            fontFamily: FONT.mono,
            fontSize: 20,
            fontWeight: 700,
            letterSpacing: '0.2em',
            color: COLORS.muted,
            marginBottom: 18,
            ...riseIn(frame, fps, 12, 20),
          }}
        >
          WHAT PROOFLOOP RECORDED
        </div>

        {/* network evidence */}
        <div
          style={{
            padding: '22px 26px 24px',
            borderRadius: 22,
            background: 'rgba(12,20,38,0.86)',
            border: '1px solid rgba(255,255,255,0.12)',
            boxShadow: '0 18px 50px rgba(0,0,0,0.4)',
            ...slideIn(frame, fps, 18, 60),
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <span style={{ fontFamily: FONT.mono, fontSize: 21, color: COLORS.soft, letterSpacing: '0.03em' }}>
              POST /api/login
            </span>
            <span
              style={{
                fontFamily: FONT.mono,
                fontWeight: 700,
                fontSize: 18,
                padding: '5px 14px',
                borderRadius: 999,
                color: COLORS.greenBright,
                background: 'rgba(16,185,129,0.14)',
                border: '1px solid rgba(52,211,153,0.45)',
              }}
            >
              HTTP {okPost.status}
            </span>
          </div>
          <div
            style={{
              fontFamily: FONT.mono,
              fontSize: 18.5,
              lineHeight: 1.5,
              color: '#DCE6F5',
              wordBreak: 'break-word',
            }}
          >
            {okPost.responseBody}
          </div>
          <div
            style={{
              marginTop: 12,
              fontFamily: FONT.mono,
              fontSize: 19,
              fontWeight: 700,
              color: COLORS.amberSoft,
            }}
          >
            no token in the response
          </div>
        </div>

        {/* console evidence */}
        <div
          style={{
            marginTop: 20,
            padding: '22px 26px 24px',
            borderRadius: 22,
            background: 'rgba(34,10,18,0.78)',
            border: '1px solid rgba(244,63,94,0.42)',
            boxShadow: '0 18px 50px rgba(0,0,0,0.4), 0 0 44px rgba(244,63,94,0.10)',
            ...slideIn(frame, fps, 32, 60),
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 12,
            }}
          >
            <span style={{ fontFamily: FONT.mono, fontSize: 20, fontWeight: 700, color: COLORS.redSoft, letterSpacing: '0.06em' }}>
              CONSOLE ERROR
            </span>
            <span
              style={{
                fontFamily: FONT.mono,
                fontSize: 19,
                fontWeight: 700,
                padding: '5px 14px',
                borderRadius: 999,
                color: COLORS.redSoft,
                background: 'rgba(244,63,94,0.14)',
                border: '1px solid rgba(244,63,94,0.45)',
              }}
            >
              {errLoc}
            </span>
          </div>
          <div
            style={{
              fontFamily: FONT.mono,
              fontSize: 20,
              lineHeight: 1.5,
              color: '#FFE4E6',
            }}
          >
            {errFirstLine}
          </div>
        </div>

        <div
          style={{
            marginTop: 22,
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            fontFamily: FONT.mono,
            fontSize: 19,
            color: COLORS.dim,
            ...riseIn(frame, fps, 48, 16),
          }}
        >
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: COLORS.red }} />
          runs/demo/attempt-1/console · network · evidence.json
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const Attempt1: React.FC = () => {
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
        <Sequence from={0} durationInFrames={93}>
          <Beat1 />
        </Sequence>
        <Sequence from={93} durationInFrames={87}>
          <Beat2 />
        </Sequence>
        <Sequence from={180} durationInFrames={60}>
          <Beat3 />
        </Sequence>
        <Sequence from={240} durationInFrames={132}>
          <Beat4 />
        </Sequence>
      </div>
      {/* red vignette pulse during evidence beat */}
      <AbsoluteFill
        style={{
          pointerEvents: 'none',
          background: 'radial-gradient(ellipse 80% 80% at 50% 50%, transparent 55%, rgba(190,18,60,0.16) 100%)',
          opacity: interpolate(frame, [236, 252], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
        }}
      />
    </AbsoluteFill>
  );
};
