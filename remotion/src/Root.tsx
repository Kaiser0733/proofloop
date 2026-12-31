import React from 'react';
import { Composition } from 'remotion';
import { ProofLoopDemo } from './ProofLoopDemo';
import { FPS, HEIGHT, TOTAL_FRAMES, WIDTH } from './timeline';

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="ProofLoopDemo"
      component={ProofLoopDemo}
      durationInFrames={TOTAL_FRAMES}
      fps={FPS}
      width={WIDTH}
      height={HEIGHT}
    />
  );
};
