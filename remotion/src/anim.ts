import { Easing, interpolate, spring } from 'remotion';

export const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export const sp = (
  frame: number,
  fps: number,
  delay = 0,
  config: { damping?: number; stiffness?: number; mass?: number; overshootClamping?: boolean } = {},
) => {
  return spring({
    frame: Math.max(0, frame - delay),
    fps,
    config: {
      damping: config.damping ?? 16,
      stiffness: config.stiffness ?? 140,
      mass: config.mass ?? 0.8,
      overshootClamping: config.overshootClamping ?? false,
    },
  });
};

export const riseIn = (
  frame: number,
  fps: number,
  delay = 0,
  distance = 40,
  config: { damping?: number; stiffness?: number; mass?: number } = {},
): React.CSSProperties => {
  const s = sp(frame, fps, delay, config);
  return {
    opacity: clamp01(s * 1.5),
    transform: `translateY(${(1 - s) * distance}px)`,
  };
};

export const slideIn = (
  frame: number,
  fps: number,
  delay = 0,
  distance = 70,
  config: { damping?: number; stiffness?: number; mass?: number } = {},
): React.CSSProperties => {
  const s = sp(frame, fps, delay, config);
  return {
    opacity: clamp01(s * 1.6),
    transform: `translateX(${(1 - s) * distance}px)`,
  };
};

export const popIn = (
  frame: number,
  fps: number,
  delay = 0,
  config: { damping?: number; stiffness?: number; mass?: number } = {},
): React.CSSProperties => {
  const s = sp(frame, fps, delay, config);
  return {
    opacity: clamp01(s * 2),
    transform: `scale(${0.72 + 0.28 * s})`,
  };
};

export const fade = (frame: number, start: number, end: number, from = 0, to = 1) =>
  interpolate(frame, [start, end], [from, to], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

export const easeInOut = (frame: number, start: number, end: number) =>
  interpolate(frame, [start, end], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.inOut(Easing.cubic),
  });

export const pulse = (frame: number, period: number, min = 0, max = 1) =>
  min + (max - min) * (0.5 + 0.5 * Math.sin((frame / period) * Math.PI * 2));

export const deterministic = (i: number, salt = 0) => {
  const v = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return v - Math.floor(v);
};
