import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { ensureDir } from './util.js';

function ffmpegTimeoutMs() {
  const configured = Number(process.env.PROOFLOOP_FFMPEG_TIMEOUT_MS);
  return Number.isFinite(configured) && configured > 0 ? configured : 300000;
}

export function findFfmpeg() {
  const candidate = process.env.FFMPEG_PATH || 'ffmpeg';
  const probe = spawnSync(candidate, ['-version'], { encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024 });
  if (probe.error || probe.status !== 0) {
    const detail = probe.error ? probe.error.message : `exit ${probe.status}`;
    throw new Error(
      `ffmpeg is required for video assembly but "${candidate}" could not be executed (${detail}). ` +
      'Install ffmpeg (or set FFMPEG_PATH).',
    );
  }
  return candidate;
}

function run(cmd, args, { cwd, timeoutMs = ffmpegTimeoutMs() } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGKILL'); } catch { /* already exited */ }
      reject(new Error(`${cmd} timed out after ${timeoutMs}ms: ${stderr.slice(-1500)}`));
    }, timeoutMs);
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    };
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (err) => finish(reject, err));
    child.on('close', (code, signal) => {
      if (code === 0) finish(resolve, { stdout, stderr });
      else finish(reject, new Error(`${cmd} exited with code ${code}${signal ? ` (signal ${signal})` : ''}: ${stderr.slice(-1500)}`));
    });
  });
}

export function ffprobeDurationMs(ffprobe, file) {
  const probe = spawnSync(ffprobe, [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file,
  ], { encoding: 'utf8', timeout: 20000, maxBuffer: 1024 * 1024 });
  if (probe.error || probe.status !== 0) return null;
  const sec = parseFloat(String(probe.stdout).trim());
  return Number.isFinite(sec) ? Math.round(sec * 1000) : null;
}

/**
 * Stitch timestamped JPEG frames into a constant-framerate H.264 MP4 whose
 * timeline matches the evidence timestamps 1:1.
 *
 * Each output tick (1/fps) is mapped to the most recent captured frame at or
 * before that tick, then encoded as a numbered image sequence. This avoids
 * concat-demuxer duration drift and guarantees ffprobe duration ≈ wall time.
 */
export async function stitchFramesToMp4({
  frames, outFile, width = 1280, height = 720, fps = 10, durationMs = null, log = () => {},
}) {
  if (!frames || frames.length === 0) throw new Error('No frames were captured; cannot assemble video');
  const ffmpeg = findFfmpeg();
  ensureDir(path.dirname(outFile));
  const sorted = [...frames].filter((f) => f && f.file && fs.existsSync(f.file)).sort((a, b) => a.tMs - b.tMs);
  if (sorted.length === 0) throw new Error('No readable captured frames remain; cannot assemble video');
  const lastT = sorted[sorted.length - 1].tMs;
  const endMs = Math.max(durationMs || 0, lastT + 100);
  const interval = 1000 / fps;
  const totalFrames = Math.max(1, Math.ceil(endMs / interval));
  const cfrDir = path.join(path.dirname(outFile), '.frames-cfr');
  fs.rmSync(cfrDir, { recursive: true, force: true });
  ensureDir(cfrDir);

  try {
    let idx = 0;
    for (let k = 0; k < totalFrames; k++) {
      const tick = k * interval;
      while (idx + 1 < sorted.length && sorted[idx + 1].tMs <= tick) idx++;
      const src = path.resolve(sorted[idx].file);
      const dest = path.join(cfrDir, `frame_${String(k + 1).padStart(6, '0')}.jpg`);
      try {
        fs.symlinkSync(src, dest);
      } catch {
        fs.copyFileSync(src, dest);
      }
    }
    const filter = `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,format=yuv420p`;
    log(`stitching ${sorted.length} captured frames -> ${totalFrames} frames @${fps}fps -> ${path.basename(outFile)} (${width}x${height}, ~${(endMs / 1000).toFixed(1)}s)`);
    await run(ffmpeg, [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-framerate', String(fps),
      '-i', path.join(cfrDir, 'frame_%06d.jpg'),
      '-vf', filter,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '25',
      '-movflags', '+faststart',
      outFile,
    ], { cwd: path.dirname(outFile) });
  } finally {
    fs.rmSync(cfrDir, { recursive: true, force: true });
  }
  const ffprobe = process.env.FFPROBE_PATH || 'ffprobe';
  const videoDurationMs = ffprobeDurationMs(ffprobe, outFile);
  const size = fs.statSync(outFile).size;
  return { file: outFile, width, height, fps, durationMs: videoDurationMs ?? endMs, size };
}

/** Convert a Playwright WebM recording to MP4 (H.264) for Step 5 compatibility. */
export async function convertWebmToMp4({ inFile, outFile, width = 1280, height = 720, fps = 25, log = () => {} }) {
  const ffmpeg = findFfmpeg();
  if (!inFile || !fs.existsSync(inFile) || fs.statSync(inFile).size === 0) {
    throw new Error(`Playwright native video recording is missing or empty: ${inFile || '(none)'}`);
  }
  ensureDir(path.dirname(outFile));
  const filter = `fps=${fps},scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,format=yuv420p`;
  log(`converting native Playwright video ${path.basename(inFile)} -> ${path.basename(outFile)}`);
  await run(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y', '-i', inFile,
    '-vf', filter, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '25',
    '-movflags', '+faststart', outFile,
  ]);
  const ffprobe = process.env.FFPROBE_PATH || 'ffprobe';
  const durationMs = ffprobeDurationMs(ffprobe, outFile);
  return { file: outFile, width, height, fps, durationMs: durationMs ?? null, size: fs.statSync(outFile).size };
}
