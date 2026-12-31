import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Sequence,
  interpolate,
  interpolateColors,
  staticFile,
  useCurrentFrame,
} from 'remotion';
import { COLORS, SCENE, TOTAL_FRAMES } from './timeline';
import './fonts';
import runData from './generated/run-data.json';
import { Background } from './components/Background';
import { TopBar } from './components/TopBar';
import { Hook } from './scenes/Hook';
import { Claim } from './scenes/Claim';
import { Attempt1 } from './scenes/Attempt1';
import { VerdictFail } from './scenes/VerdictFail';
import { Fix } from './scenes/Fix';
import { Attempt2 } from './scenes/Attempt2';
import { VerdictPass } from './scenes/VerdictPass';
import { Receipt } from './scenes/Receipt';
import { EndCard } from './scenes/EndCard';

const MUSIC_VOLUME = 0.42;

const SCENE_THEME = [
  { from: SCENE.hook.from, primary: '#6366F1', secondary: '#22D3EE', accent: '#A5B4FC', chapter: 'Real recordings' },
  { from: SCENE.claim.from, primary: '#F59E0B', secondary: '#6366F1', accent: '#FCD34D', chapter: 'The claim' },
  { from: SCENE.attempt1.from, primary: '#6366F1', secondary: '#F43F5E', accent: '#FDA4AF', chapter: 'Attempt 1 · Recording' },
  { from: SCENE.verdictFail.from, primary: '#F43F5E', secondary: '#7F1D1D', accent: '#FDA4AF', chapter: 'Step 5 verdict' },
  { from: SCENE.fix.from, primary: '#F59E0B', secondary: '#6366F1', accent: '#FCD34D', chapter: 'Fix loop' },
  { from: SCENE.attempt2.from, primary: '#10B981', secondary: '#6366F1', accent: '#6EE7B7', chapter: 'Attempt 2 · Recording' },
  { from: SCENE.verdictPass.from, primary: '#10B981', secondary: '#22D3EE', accent: '#6EE7B7', chapter: 'Step 5 verdict' },
  { from: SCENE.receipt.from, primary: '#6366F1', secondary: '#22D3EE', accent: '#A5B4FC', chapter: 'Receipt' },
  { from: SCENE.end.from, primary: '#6366F1', secondary: '#8B5CF6', accent: '#A5B4FC', chapter: 'ProofLoop' },
] as const;

type ThemeKey = 'primary' | 'secondary' | 'accent';

const buildStops = (key: ThemeKey): [number[], string[]] => {
  const frames: number[] = [];
  const colors: string[] = [];
  SCENE_THEME.forEach((s, i) => {
    if (i > 0) {
      frames.push(s.from - 14);
      colors.push(SCENE_THEME[i - 1][key]);
    }
    frames.push(s.from);
    colors.push(s[key]);
  });
  frames.push(TOTAL_FRAMES);
  colors.push(SCENE_THEME[SCENE_THEME.length - 1][key]);
  return [frames, colors];
};

const [primaryFrames, primaryColors] = buildStops('primary');
const [secondaryFrames, secondaryColors] = buildStops('secondary');
const [accentFrames, accentColors] = buildStops('accent');

const BOUNDARIES: Array<{ frame: number; color: string }> = [
  { frame: SCENE.claim.from, color: '#FCD34D' },
  { frame: SCENE.attempt1.from, color: '#A5B4FC' },
  { frame: SCENE.verdictFail.from, color: '#FDA4AF' },
  { frame: SCENE.fix.from, color: '#FCD34D' },
  { frame: SCENE.attempt2.from, color: '#6EE7B7' },
  { frame: SCENE.verdictPass.from, color: '#6EE7B7' },
  { frame: SCENE.receipt.from, color: '#A5B4FC' },
  { frame: SCENE.end.from, color: '#C7D2FE' },
];

type Cue = { at: number; src: string; volume: number };

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

const SFX_CUES: Cue[] = [
  { at: 36, src: 'sfx-impact.mp3', volume: 0.42 },
  { at: SCENE.claim.from, src: 'sfx-whoosh.mp3', volume: 0.34 },
  { at: SCENE.claim.from + 56, src: 'sfx-impact.mp3', volume: 0.34 },
  { at: SCENE.claim.from + 56, src: 'sfx-pop.mp3', volume: 0.22 },
  { at: SCENE.attempt1.from, src: 'sfx-whoosh.mp3', volume: 0.36 },
  { at: SCENE.attempt1.from, src: 'sfx-impact.mp3', volume: 0.22 },
  { at: SCENE.attempt1.from + 36, src: 'sfx-error.mp3', volume: 0.3 },
  { at: SCENE.attempt1.from + 93, src: 'sfx-pop.mp3', volume: 0.18 },
  { at: SCENE.attempt1.from + 117, src: 'sfx-error.mp3', volume: 0.3 },
  { at: SCENE.attempt1.from + 180, src: 'sfx-pop.mp3', volume: 0.18 },
  { at: SCENE.attempt1.from + 201, src: 'sfx-error.mp3', volume: 0.3 },
  { at: SCENE.attempt1.from + 240, src: 'sfx-whoosh.mp3', volume: 0.3 },
  { at: SCENE.attempt1.from + 258, src: 'sfx-pop.mp3', volume: 0.18 },
  { at: SCENE.attempt1.from + 272, src: 'sfx-pop.mp3', volume: 0.18 },
  { at: SCENE.verdictFail.from, src: 'sfx-impact.mp3', volume: 0.5 },
  { at: SCENE.verdictFail.from + 4, src: 'sfx-fail.mp3', volume: 0.42 },
  ...range(7).map((i) => ({ at: SCENE.verdictFail.from + 16 + i * 6, src: 'sfx-pop.mp3', volume: 0.1 })),
  { at: SCENE.verdictFail.from + 104, src: 'sfx-pop.mp3', volume: 0.2 },
  { at: SCENE.fix.from, src: 'sfx-whoosh.mp3', volume: 0.36 },
  { at: SCENE.fix.from + 4, src: 'sfx-pop.mp3', volume: 0.2 },
  { at: SCENE.fix.from + 28, src: 'sfx-pop.mp3', volume: 0.18 },
  { at: SCENE.fix.from + 84, src: 'sfx-pop.mp3', volume: 0.15 },
  { at: SCENE.fix.from + 93, src: 'sfx-pop.mp3', volume: 0.15 },
  { at: SCENE.fix.from + 102, src: 'sfx-pop.mp3', volume: 0.15 },
  { at: SCENE.fix.from + 112, src: 'sfx-riser.mp3', volume: 0.34 },
  { at: SCENE.attempt2.from, src: 'sfx-impact.mp3', volume: 0.46 },
  { at: SCENE.attempt2.from, src: 'sfx-whoosh.mp3', volume: 0.28 },
  { at: SCENE.attempt2.from + 48, src: 'sfx-pop.mp3', volume: 0.24 },
  { at: SCENE.attempt2.from + 102, src: 'sfx-whoosh.mp3', volume: 0.2 },
  { at: SCENE.attempt2.from + 174, src: 'sfx-whoosh.mp3', volume: 0.3 },
  { at: SCENE.attempt2.from + 180, src: 'sfx-pop.mp3', volume: 0.16 },
  { at: SCENE.attempt2.from + 288, src: 'sfx-pop.mp3', volume: 0.2 },
  { at: SCENE.verdictPass.from, src: 'sfx-impact.mp3', volume: 0.48 },
  { at: SCENE.verdictPass.from + 4, src: 'sfx-chime.mp3', volume: 0.42 },
  ...range(7).map((i) => ({ at: SCENE.verdictPass.from + 16 + i * 6, src: 'sfx-pop.mp3', volume: 0.09 })),
  { at: SCENE.verdictPass.from + 96, src: 'sfx-pop.mp3', volume: 0.16 },
  { at: SCENE.receipt.from, src: 'sfx-whoosh.mp3', volume: 0.36 },
  { at: SCENE.receipt.from + 78, src: 'sfx-pop.mp3', volume: 0.2 },
  { at: SCENE.end.from, src: 'sfx-impact.mp3', volume: 0.42 },
  { at: SCENE.end.from + 4, src: 'sfx-logo.mp3', volume: 0.44 },
  { at: SCENE.end.from + 42, src: 'sfx-pop.mp3', volume: 0.2 },
];

export const ProofLoopDemo: React.FC = () => {
  const frame = useCurrentFrame();

  const primary = interpolateColors(frame, primaryFrames, primaryColors);
  const secondary = interpolateColors(frame, secondaryFrames, secondaryColors);
  const accent = interpolateColors(frame, accentFrames, accentColors);
  const theme = [...SCENE_THEME].reverse().find((s) => frame >= s.from) || SCENE_THEME[0];

  const topBarOpacity =
    frame >= SCENE.end.from
      ? 0
      : interpolate(frame, [12, 40], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.bg, color: COLORS.white }}>
      <Background primary={primary} secondary={secondary} />

      {/* scenes */}
      <Sequence from={SCENE.hook.from} durationInFrames={SCENE.hook.dur}>
        <Hook />
      </Sequence>
      <Sequence from={SCENE.claim.from} durationInFrames={SCENE.claim.dur}>
        <Claim />
      </Sequence>
      <Sequence from={SCENE.attempt1.from} durationInFrames={SCENE.attempt1.dur}>
        <Attempt1 />
      </Sequence>
      <Sequence from={SCENE.verdictFail.from} durationInFrames={SCENE.verdictFail.dur}>
        <VerdictFail />
      </Sequence>
      <Sequence from={SCENE.fix.from} durationInFrames={SCENE.fix.dur}>
        <Fix />
      </Sequence>
      <Sequence from={SCENE.attempt2.from} durationInFrames={SCENE.attempt2.dur}>
        <Attempt2 />
      </Sequence>
      <Sequence from={SCENE.verdictPass.from} durationInFrames={SCENE.verdictPass.dur}>
        <VerdictPass />
      </Sequence>
      <Sequence from={SCENE.receipt.from} durationInFrames={SCENE.receipt.dur}>
        <Receipt />
      </Sequence>
      <Sequence from={SCENE.end.from} durationInFrames={SCENE.end.dur}>
        <EndCard />
      </Sequence>

      {/* transition flashes */}
      {BOUNDARIES.map((b) => {
        const d = frame - b.frame;
        if (d < -3 || d > 12) return null;
        const opacity = interpolate(d, [-3, 0, 12], [0, 0.22, 0], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });
        return (
          <AbsoluteFill
            key={b.frame}
            style={{
              pointerEvents: 'none',
              zIndex: 30,
              opacity,
              background: `radial-gradient(ellipse 70% 60% at 50% 48%, ${b.color} 0%, transparent 72%)`,
              mixBlendMode: 'screen',
            }}
          />
        );
      })}

      {/* persistent top bar */}
      <TopBar chapter={theme.chapter} accent={accent} runId={runData.runId} opacity={topBarOpacity} />

      {/* progress bar */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: 4,
          background: 'rgba(255,255,255,0.08)',
          zIndex: 50,
        }}
      >
        <div
          style={{
            height: '100%',
            width: `${(frame / (TOTAL_FRAMES - 1)) * 100}%`,
            background: 'linear-gradient(90deg, #6366F1 0%, #8B5CF6 45%, #34D399 100%)',
            boxShadow: '0 0 12px rgba(99,102,241,0.6)',
          }}
        />
        {Object.values(SCENE)
          .slice(1)
          .map((s) => (
            <div
              key={s.from}
              style={{
                position: 'absolute',
                top: 0,
                left: `${(s.from / TOTAL_FRAMES) * 100}%`,
                width: 2,
                height: 4,
                background: 'rgba(5,7,14,0.75)',
              }}
            />
          ))}
      </div>

      {/* audio: continuous music bed + SFX cues */}
      <Audio src={staticFile('audio/music.mp3')} volume={MUSIC_VOLUME} />
      {SFX_CUES.map((cue, i) => (
        <Sequence key={`${cue.src}-${i}`} from={cue.at}>
          <Audio src={staticFile(`audio/${cue.src}`)} volume={cue.volume} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};
