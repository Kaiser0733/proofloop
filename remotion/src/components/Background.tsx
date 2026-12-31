import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';

export const Background: React.FC<{ primary: string; secondary: string }> = ({ primary, secondary }) => {
  const frame = useCurrentFrame();
  const driftX = Math.sin(frame / 150) * 70;
  const driftY = Math.cos(frame / 190) * 50;
  const driftX2 = Math.cos(frame / 170) * 80;
  const driftY2 = Math.sin(frame / 130) * 60;

  return (
    <AbsoluteFill style={{ backgroundColor: '#05070E', overflow: 'hidden' }}>
      {/* base wash */}
      <AbsoluteFill
        style={{
          background: `linear-gradient(180deg, #070A15 0%, #05070E 55%, #04060C 100%)`,
        }}
      />
      {/* primary glow */}
      <div
        style={{
          position: 'absolute',
          left: -420 + driftX,
          top: -480 + driftY,
          width: 1500,
          height: 1500,
          borderRadius: '50%',
          background: `radial-gradient(circle at 50% 50%, ${primary}55 0%, ${primary}22 34%, transparent 68%)`,
          filter: 'blur(30px)',
        }}
      />
      {/* secondary glow */}
      <div
        style={{
          position: 'absolute',
          right: -520 + driftX2,
          bottom: -620 + driftY2,
          width: 1600,
          height: 1600,
          borderRadius: '50%',
          background: `radial-gradient(circle at 50% 50%, ${secondary}44 0%, ${secondary}1c 36%, transparent 68%)`,
          filter: 'blur(36px)',
        }}
      />
      {/* fine grid */}
      <AbsoluteFill
        style={{
          backgroundImage:
            'linear-gradient(rgba(255,255,255,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.05) 1px, transparent 1px)',
          backgroundSize: '84px 84px',
          backgroundPosition: `${(frame * 0.25) % 84 - 84}px ${(frame * 0.12) % 84 - 84}px`,
          WebkitMaskImage: 'radial-gradient(ellipse 72% 64% at 50% 46%, rgba(0,0,0,0.95) 0%, transparent 100%)',
          maskImage: 'radial-gradient(ellipse 72% 64% at 50% 46%, rgba(0,0,0,0.95) 0%, transparent 100%)',
          opacity: 0.75,
        }}
      />
      {/* vignette */}
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(ellipse 85% 80% at 50% 45%, transparent 42%, rgba(0,0,0,0.5) 100%)',
        }}
      />
    </AbsoluteFill>
  );
};
