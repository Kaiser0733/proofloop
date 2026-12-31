import { continueRender, delayRender, staticFile } from 'remotion';

const fontDefs: Array<{ family: string; file: string; weight: string }> = [
  { family: 'Space Grotesk', file: 'fonts/SpaceGrotesk-var.woff2', weight: '300 700' },
  { family: 'Inter', file: 'fonts/Inter-400.woff2', weight: '400 900' },
  { family: 'JetBrains Mono', file: 'fonts/JetBrainsMono-var.woff2', weight: '100 800' },
];

if (typeof document !== 'undefined') {
  const handle = delayRender('Loading ProofLoop demo fonts');
  Promise.all(
    fontDefs.map((f) =>
      new FontFace(f.family, `url(${staticFile(f.file)}) format('woff2')`, {
        weight: f.weight,
        style: 'normal',
      })
        .load()
        .then((loaded) => {
          document.fonts.add(loaded);
        }),
    ),
  )
    .then(() => continueRender(handle))
    .catch((err) => {
      console.error('Font loading failed', err);
      continueRender(handle);
    });
}
