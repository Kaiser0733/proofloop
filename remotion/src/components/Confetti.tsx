import React from 'react';
import { interpolate, useVideoConfig } from 'remotion';
import { COLORS } from '../timeline';
import { deterministic } from '../anim';

const COLORS_LIST = [COLORS.greenBright, COLORS.indigoLight, COLORS.amberSoft, '#FFFFFF', COLORS.cyan, COLORS.violet];

/** Deterministic celebratory burst, no Math.random. */
export const Confetti: React.FC<{ frame: number; originX: number; originY: number; count?: number }> = ({
  frame,
  originX,
  originY,
  count = 44,
}) => {
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const start = 0.12;
  const age = t - start;
  if (age < 0 || age > 2.4) return null;
  const items = [];
  for (let i = 0; i < count; i++) {
    const angle = -Math.PI * 0.12 - deterministic(i, 1) * Math.PI * 0.76; // upward fan
    const speed = 620 + deterministic(i, 2) * 1050;
    const drag = 0.86;
    const dist = speed * (1 - Math.exp(-age * 1.9)) * drag;
    const vx = Math.cos(angle) * speed * 0.95;
    const vy = Math.sin(angle) * speed;
    const gravity = 900;
    const x = originX + vx * (1 - Math.exp(-age * 1.6)) / 1.6 + Math.sin(age * 5 + i) * 12;
    const y = originY + vy * (1 - Math.exp(-age * 1.6)) / 1.6 + gravity * age * age * 0.5;
    const rot = deterministic(i, 3) * 360 + age * (240 + deterministic(i, 4) * 420);
    const w = 8 + deterministic(i, 5) * 12;
    const h = 14 + deterministic(i, 6) * 22;
    const opacity = interpolate(age, [0, 0.08, 1.5, 2.2], [0, 1, 1, 0], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });
    const color = COLORS_LIST[i % COLORS_LIST.length];
    items.push(
      <div
        key={i}
        style={{
          position: 'absolute',
          left: x,
          top: y,
          width: w,
          height: h,
          borderRadius: 3,
          background: color,
          opacity,
          transform: `rotate(${rot}deg) scaleY(${0.65 + 0.35 * Math.sin(age * 12 + i)})`,
          boxShadow: `0 0 14px ${color}55`,
        }}
      />,
    );
  }
  return <>{items}</>;
};
