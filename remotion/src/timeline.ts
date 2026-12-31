export const FPS = 30;
export const WIDTH = 1920;
export const HEIGHT = 1080;

export const SCENE = {
  hook: { from: 0, dur: 144 },
  claim: { from: 144, dur: 168 },
  attempt1: { from: 312, dur: 372 },
  verdictFail: { from: 684, dur: 264 },
  fix: { from: 948, dur: 168 },
  attempt2: { from: 1116, dur: 336 },
  verdictPass: { from: 1452, dur: 252 },
  receipt: { from: 1704, dur: 234 },
  end: { from: 1938, dur: 210 },
} as const;

export const TOTAL_FRAMES = 2148; // 71.6 s @ 30 fps
export const DURATION_SECONDS = TOTAL_FRAMES / FPS;

export const FONT = {
  display: '"Space Grotesk", "Liberation Sans", sans-serif',
  sans: '"Inter", "Liberation Sans", sans-serif',
  mono: '"JetBrains Mono", "DejaVu Sans Mono", monospace',
} as const;

export const COLORS = {
  bg: '#05070E',
  bg2: '#0A1122',
  panel: '#0B1224',
  panel2: '#0F1730',
  line: 'rgba(255,255,255,0.10)',
  lineStrong: 'rgba(255,255,255,0.18)',
  white: '#F8FAFC',
  soft: '#CBD5E1',
  muted: '#8B9BB4',
  dim: '#5B6B84',
  indigo: '#6366F1',
  indigoLight: '#A5B4FC',
  indigoDeep: '#312E81',
  violet: '#8B5CF6',
  red: '#F43F5E',
  redDeep: '#BE123C',
  redSoft: '#FDA4AF',
  green: '#10B981',
  greenBright: '#34D399',
  greenSoft: '#6EE7B7',
  amber: '#F59E0B',
  amberSoft: '#FCD34D',
  cyan: '#22D3EE',
  ink: '#0F172A',
} as const;
