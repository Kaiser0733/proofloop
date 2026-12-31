// Capture the real, committed ProofLoop receipt page (runs/demo/final-receipt/index.html).
// These screenshots are used as real artifacts in the demo video; nothing is mocked.
import { chromium } from '../../node_modules/playwright/index.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const outDir = path.join(root, 'remotion', 'public', 'artifacts');
fs.mkdirSync(outDir, { recursive: true });

const exe = process.env.PROOFLOOP_CHROME_PATH || '/opt/hatch/bin/hatch-chromium-sandbox';
const browser = await chromium.launch({
  executablePath: fs.existsSync(exe) ? exe : undefined,
  headless: true,
  args: ['--no-sandbox', '--disable-gpu'],
});

const url = 'file://' + path.join(root, 'runs', 'demo', 'final-receipt', 'index.html');
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
await page.goto(url, { waitUntil: 'load', timeout: 30000 });
// Let the poster/preview frame of the real recorded video paint.
await page.waitForTimeout(1200);
await page.screenshot({ path: path.join(outDir, 'receipt-top.png') });
const fullPath = path.join(outDir, 'receipt-full.png');
await page.screenshot({ path: fullPath, fullPage: true });
const size = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight }));
const title = await page.title();
await browser.close();
console.log(JSON.stringify({ title, ...size, fullPath }, null, 2));
