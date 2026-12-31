import fs from 'node:fs';
import path from 'node:path';

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function writeText(file, text) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, text, 'utf8');
  return file;
}

export function writeJson(file, value) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8');
  return file;
}

export function readText(file) {
  return fs.readFileSync(file, 'utf8');
}

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function exists(file) {
  return fs.existsSync(file);
}

/** Format milliseconds as MM:SS (e.g. 00:07). */
export function formatMMSS(ms) {
  const total = Math.max(0, Math.round(Number(ms || 0) / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Format milliseconds as MM:SS.d for logs. */
export function formatClock(ms) {
  const safe = Math.max(0, Number(ms || 0));
  const m = Math.floor(safe / 60000);
  const s = Math.floor((safe % 60000) / 1000);
  const d = Math.floor((safe % 1000) / 100);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${d}`;
}

export function slugTime(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}${p(date.getUTCMonth() + 1)}${p(date.getUTCDate())}-${p(date.getUTCHours())}${p(date.getUTCMinutes())}${p(date.getUTCSeconds())}`;
}

export function shortId(prefix = 'pl') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Minimal argv parser: --key value, --key=value, boolean flags, positional list. */
export function parseArgs(argv, booleanFlags = new Set()) {
  const opts = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      let key;
      let value;
      if (eq !== -1) {
        key = arg.slice(2, eq);
        value = arg.slice(eq + 1);
      } else {
        key = arg.slice(2);
        if (booleanFlags.has(key)) value = true;
        else {
          const next = argv[i + 1];
          if (next === undefined || (next.startsWith('--') && next.length > 2)) value = true;
          else { value = next; i++; }
        }
      }
      opts[key] = value;
    } else {
      positional.push(arg);
    }
  }
  return { opts, positional };
}

export function toNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function truncate(text, max = 2000) {
  const s = String(text ?? '');
  if (s.length <= max) return s;
  return s.slice(0, max) + `… [${s.length - max} chars truncated]`;
}

export function relativeTo(base, target) {
  return path.relative(base, target).split(path.sep).join('/');
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function stripAnsi(s) {
  return String(s).replace(/\u001b\[[0-9;]*m/g, '');
}
