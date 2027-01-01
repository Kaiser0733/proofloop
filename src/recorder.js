import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { ensureDir, exists, formatClock, readJson, sleep, truncate, writeJson } from './util.js';
import { convertWebmToMp4, stitchFramesToMp4 } from './video.js';

const DEFAULT_VIEWPORT = { width: 1280, height: 720 };
const EVIDENCE_LIMITS = { console: 2000, pageErrors: 500, network: 2000, deadClicks: 500 };

function pushLimited(evidence, key, item) {
  if (!Array.isArray(evidence[key])) evidence[key] = [];
  const limit = EVIDENCE_LIMITS[key];
  if (limit && evidence[key].length >= limit) {
    if (!evidence.truncated) evidence.truncated = {};
    evidence.truncated[key] = (evidence.truncated[key] || 0) + 1;
    return false;
  }
  evidence[key].push(item);
  return true;
}

export function loadScenario(scenarioPath) {
  const file = path.resolve(scenarioPath);
  const scenario = readJson(file);
  return { scenario, scenarioPath: file };
}

export function resolveUrl(baseUrl, target) {
  if (!target) return baseUrl;
  if (/^https?:\/\//i.test(target)) return target;
  const base = String(baseUrl).replace(/\/+$/, '');
  return `${base}${target.startsWith('/') ? '' : '/'}${target}`;
}

export function findChromeExecutable(explicit) {
  if (explicit) {
    if (!exists(explicit)) throw new Error(`Chrome executable not found: ${explicit}`);
    return explicit;
  }
  if (process.env.PROOFLOOP_CHROME_PATH) {
    if (!exists(process.env.PROOFLOOP_CHROME_PATH)) {
      throw new Error(`PROOFLOOP_CHROME_PATH not found: ${process.env.PROOFLOOP_CHROME_PATH}`);
    }
    return process.env.PROOFLOOP_CHROME_PATH;
  }
  const candidates = [
    '/opt/hatch/bin/hatch-chromium-sandbox', // Hatch VM sandboxed Chromium
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/opt/meta-chromium/chrome',
  ];
  for (const candidate of candidates) {
    if (exists(candidate)) {
      // /opt/meta-chromium/chrome refuses startup without Hatch policy flags; only use it as a last resort if wrapper absent.
      if (candidate === '/opt/meta-chromium/chrome' && exists('/opt/hatch/bin/hatch-chromium-sandbox')) continue;
      return candidate;
    }
  }
  return undefined; // let Playwright use its bundled chromium
}

async function waitForServer(url, { timeoutMs = 15000, childState = null } = {}) {
  const started = Date.now();
  let lastError = '';
  while (Date.now() - started < timeoutMs) {
    if (childState && childState.exited) {
      throw new Error(`App server exited before becoming ready (code=${childState.code}, signal=${childState.signal})`);
    }
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (res.status < 500) return true;
      lastError = `HTTP ${res.status}`;
    } catch (err) {
      lastError = err?.message || String(err);
    }
    await sleep(150);
  }
  throw new Error(`App did not become ready at ${url} within ${timeoutMs}ms (${lastError})`);
}

async function startAppServer(app, outDir, cwd, log) {
  const readyUrl = resolveUrl(app.url, app.readyPath || '/');
  if (!app.start) {
    await waitForServer(readyUrl, { timeoutMs: app.readyTimeoutMs || 15000 });
    return { stop: async () => {}, logFile: null };
  }
  const start = typeof app.start === 'string' ? { command: app.start } : app.start;
  const workdir = path.resolve(cwd, start.cwd || '.');
  const logFile = path.join(outDir, 'server.log');
  ensureDir(outDir);
  const logStream = fs.createWriteStream(logFile, { flags: 'w' });
  const child = spawn(start.command, {
    cwd: workdir,
    env: { ...process.env, ...(start.env || {}) },
    shell: true,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const state = { exited: false, code: null, signal: null };
  let tail = '';
  const onData = (buf) => {
    const text = buf.toString();
    logStream.write(text);
    tail = (tail + text).slice(-3000);
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.on('error', (err) => { state.exited = true; state.error = err.message; });
  child.on('exit', (code, signal) => { state.exited = true; state.code = code; state.signal = signal; });
  log(`starting app: ${start.command} (cwd=${workdir})`);
  try {
    await waitForServer(readyUrl, { timeoutMs: start.timeoutMs || app.readyTimeoutMs || 15000, childState: state });
  } catch (err) {
    try { await killChild(child, state); } catch {}
    logStream.end();
    throw new Error(`${err.message}\nServer log tail:\n${truncate(tail, 1500)}`);
  }
  return {
    logFile,
    stop: async () => {
      await killChild(child, state);
      await new Promise((resolve) => logStream.end(resolve));
      try {
        fs.appendFileSync(logFile, `\n[proofloop] server stopped (exit code=${state.code}, signal=${state.signal})\n`);
      } catch {}
    },
  };
}

async function killChild(child, state) {
  if (state.exited || !child.pid) return;
  try {
    if (process.platform !== 'win32') process.kill(-child.pid, 'SIGTERM');
    else child.kill('SIGTERM');
  } catch { try { child.kill('SIGTERM'); } catch {} }
  const deadline = Date.now() + 1500;
  while (!state.exited && Date.now() < deadline) await sleep(50);
  if (!state.exited) {
    try {
      if (process.platform !== 'win32') process.kill(-child.pid, 'SIGKILL');
      else child.kill('SIGKILL');
    } catch { try { child.kill('SIGKILL'); } catch {} }
  }
  await sleep(100);
}

const SENSITIVE_KEY_RE = /pass(word)?|secret|token|authorization|api[-_]?key|session|cookie|otp|pin/i;

function scrubSensitiveValue(value) {
  if (typeof value === 'string') return `<redacted:${value.length}chars>`;
  return '<redacted>';
}

function scrubObject(value, redactKeys) {
  if (Array.isArray(value)) return value.map((v) => scrubObject(v, redactKeys));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (redactKeys.test(k)) out[k] = scrubSensitiveValue(v);
      else out[k] = scrubObject(v, redactKeys);
    }
    return out;
  }
  return value;
}

function sanitizeBody(text, { redactKeys = SENSITIVE_KEY_RE } = {}) {
  if (text === null || text === undefined || text === '') return null;
  const raw = String(text);
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return truncate(JSON.stringify(scrubObject(parsed, redactKeys)), 900);
    }
  } catch { /* not JSON */ }
  // application/x-www-form-urlencoded request bodies (browser forms, OAuth callbacks).
  if (/^[^=&\s]+=[^&]*(?:&[^=&\s]+=[^&]*)*$/.test(raw)) {
    const params = new URLSearchParams(raw);
    const parts = [];
    for (const [k, v] of params) {
      const val = redactKeys.test(k) ? scrubSensitiveValue(v) : v;
      parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(val)}`);
    }
    return truncate(parts.join('&'), 500);
  }
  const scrubbed = raw.replace(
    /((?:pass(?:word)?|secret|token|authorization|api[-_]?key|session|cookie|otp|pin)\s*[=:]\s*)([^&\s,;]+)/gi,
    (_, prefix, value) => `${prefix}${scrubSensitiveValue(value)}`,
  );
  return truncate(scrubbed, 500);
}

function sanitizeUrl(rawUrl) {
  const raw = String(rawUrl ?? '');
  const isAbsolute = /^[a-z][a-z0-9+.-]*:/i.test(raw);
  try {
    const u = isAbsolute ? new URL(raw) : new URL(raw, 'http://proofloop.invalid');
    if (u.search) {
      const params = new URLSearchParams(u.search);
      let changed = false;
      for (const [k, v] of params) {
        if (SENSITIVE_KEY_RE.test(k)) {
          params.set(k, `<redacted:${v.length}chars>`);
          changed = true;
        }
      }
      if (changed) u.search = params.toString();
    }
    if (isAbsolute) return u.toString();
    if (raw.startsWith('?')) return `${u.search}${u.hash}`;
    if (raw.startsWith('/')) return `${u.pathname}${u.search}${u.hash}`;
    return `${u.pathname.replace(/^\//, '')}${u.search}${u.hash}`;
  } catch {
    return raw;
  }
}

async function updateOverlay(page, label, tMs) {
  try {
    await page.evaluate(({ text }) => {
      const styleId = '__proofOverlayStyle';
      if (!document.getElementById(styleId)) {
        const st = document.createElement('style');
        st.id = styleId;
        st.textContent = '#__proofloop_overlay{position:fixed!important;left:12px;bottom:12px;z-index:2147483647;max-width:calc(100vw - 24px);background:rgba(15,23,42,.92);color:#f8fafc;font:600 13px/1.35 ui-monospace,SFMono-Regular,Menlo,monospace;padding:8px 12px;border-radius:8px;box-shadow:0 4px 14px rgba(0,0,0,.35);pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:.2px}';
        (document.head || document.documentElement).appendChild(st);
      }
      let el = document.getElementById('__proofloop_overlay');
      if (!el) {
        el = document.createElement('div');
        el.id = '__proofloop_overlay';
        (document.body || document.documentElement).appendChild(el);
      }
      el.textContent = '● PROOFLOOP ' + text;
    }, { text: `${formatClock(tMs)} · ${label || ''}`.slice(0, 110) });
  } catch { /* navigating or detached */ }
}

async function flashClick(page, locator) {
  try {
    const box = await locator.boundingBox({ timeout: 800 });
    if (!box) return;
    await page.evaluate(({ x, y, w, h }) => {
      const old = document.getElementById('__proofloop_click');
      if (old) old.remove();
      const el = document.createElement('div');
      el.id = '__proofloop_click';
      el.style.cssText = `position:fixed!important;left:${Math.max(0, x - 4)}px;top:${Math.max(0, y - 4)}px;width:${w + 8}px;height:${h + 8}px;border:3px solid #ef4444!important;background:rgba(239,68,68,.18)!important;border-radius:8px!important;z-index:2147483646!important;pointer-events:none!important;box-sizing:border-box!important;`;
      (document.body || document.documentElement).appendChild(el);
      setTimeout(() => { try { el.remove(); } catch {} }, 800);
    }, box);
  } catch { /* ignore highlight failures */ }
}

async function snapshotDom(page) {
  try {
    return await page.evaluate(() => {
      const de = document.documentElement;
      const body = document.body;
      // Recorder overlays are not part of the app DOM and must never affect
      // visible-text comparisons (dead-click detection) or judge evidence.
      const own = Array.from(document.querySelectorAll('#__proofloop_overlay, #__proofloop_click, #__proofOverlayStyle'));
      const prevDisplay = own.map((el) => el.style.display);
      own.forEach((el) => { el.style.display = 'none'; });
      const text = (body?.innerText || '').replace(/\s+/g, ' ').trim();
      own.forEach((el, i) => { el.style.display = prevDisplay[i]; });
      return {
        url: location.href,
        title: document.title || '',
        visibleText: text.slice(0, 1600),
        visibleTextLength: text.length,
        scrollWidth: de?.scrollWidth ?? 0,
        scrollHeight: de?.scrollHeight ?? 0,
        clientWidth: de?.clientWidth ?? 0,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        horizontalOverflow: (de?.scrollWidth ?? 0) > window.innerWidth + 1,
        activeElement: document.activeElement ? (document.activeElement.id || document.activeElement.tagName) : null,
      };
    });
  } catch {
    return null;
  }
}

class FrameGrabber {
  constructor(page, framesDir, { fps = 10, quality = 76, overlayProvider = null } = {}) {
    this.page = page;
    this.framesDir = framesDir;
    this.fps = Math.max(1, Math.min(30, fps));
    this.quality = quality;
    this.overlayProvider = overlayProvider;
    this.frames = [];
    this.failures = 0;
    this.running = false;
    this.t0 = null;
    this.chain = Promise.resolve();
    this.loopPromise = null;
    this.counter = 0;
    this.lastOverlayAt = 0;
  }

  start() {
    ensureDir(this.framesDir);
    this.t0 = Date.now();
    this.running = true;
    this.loopPromise = this.#loop();
    return this.t0;
  }

  #enqueue(fn) {
    const next = this.chain.then(fn, fn);
    this.chain = next.catch(() => {});
    return next;
  }

  #loop() {
    return (async () => {
      const interval = 1000 / this.fps;
      while (this.running) {
        const tick = Date.now();
        await this.#enqueue(async () => {
          if (!this.running) return;
          const tMs = Date.now() - this.t0;
          if (this.overlayProvider && Date.now() - this.lastOverlayAt >= 400) {
            this.lastOverlayAt = Date.now();
            try {
              const info = this.overlayProvider();
              if (info) await updateOverlay(this.page, info.label, tMs);
            } catch { /* ignore overlay refresh errors */ }
          }
          const file = path.join(this.framesDir, `frame_${String(++this.counter).padStart(6, '0')}.jpg`);
          try {
            await this.page.screenshot({ path: file, type: 'jpeg', quality: this.quality, timeout: 2500, animations: 'allow', caret: 'initial' });
            this.frames.push({ file, tMs });
          } catch {
            this.failures++;
          }
        });
        const elapsed = Date.now() - tick;
        if (interval > elapsed) await sleep(interval - elapsed);
      }
    })();
  }

  async checkpoint(file) {
    return this.#enqueue(async () => {
      try {
        await this.page.screenshot({ path: file, type: 'jpeg', quality: 88, timeout: 6000, animations: 'allow', caret: 'initial' });
        return true;
      } catch {
        return false;
      }
    });
  }

  async stop() {
    this.running = false;
    if (this.loopPromise) await this.loopPromise;
    await this.chain;
    return this.frames;
  }
}

function safeName(name) {
  return String(name || 'shot').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'shot';
}

function describeAction(action) {
  const a = { type: action.type };
  for (const key of ['selector', 'path', 'url', 'key', 'name', 'width', 'height', 'ms', 'optional', 'check', 'checkpoint']) {
    if (action[key] !== undefined) {
      a[key] = (key === 'path' || key === 'url') ? sanitizeUrl(action[key]) : action[key];
    }
  }
  if (action.type === 'fill') {
    const sensitive = action.mask === true || SENSITIVE_KEY_RE.test(String(action.selector || ''));
    if (sensitive) {
      a.value = '••••••••';
      a.masked = true;
    } else {
      a.value = String(action.value ?? '');
    }
  }
  return a;
}

async function launchChromiumWithRetry(chromium, launchOptions, log) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await chromium.launch(launchOptions);
    } catch (err) {
      lastError = err;
      if (attempt === 0) {
        log(`Chromium launch failed (${truncate(err?.message || String(err), 200)}); retrying once`);
        await sleep(400);
      }
    }
  }
  throw lastError;
}

function markUnfinishedNetwork(evidence) {
  for (const entry of evidence.network || []) {
    if (entry.pending) entry.unfinishedAtStop = true;
  }
}

function finalizePendingNetwork(evidence) {
  for (const entry of evidence.network || []) {
    if (entry.pending || entry.unfinishedAtStop) {
      entry.failure = 'timeout: response did not complete before recording ended';
      entry.ok = false;
      entry.timedOut = true;
      entry.pending = false;
      delete entry.unfinishedAtStop;
    }
  }
}

function navRetrySettings(scenario, action) {
  const defaults = scenario.retry && typeof scenario.retry === 'object' ? scenario.retry : {};
  const raw = action.retries !== undefined ? action.retries : defaults.navigationRetries;
  const parsed = Number(raw);
  const retries = Number.isFinite(parsed) ? Math.max(0, Math.min(5, Math.floor(parsed))) : 1;
  const delayRaw = action.retryDelayMs !== undefined ? action.retryDelayMs : defaults.delayMs;
  const delayMs = Number.isFinite(Number(delayRaw)) ? Math.max(0, Number(delayRaw)) : 300;
  return { retries, delayMs };
}

async function runNavigationWithRetry(fn, { retries, delayMs, log, label }) {
  let attempts = 0;
  let lastError = null;
  let lastResponse = null;
  const statuses = [];
  for (let attempt = 0; attempt <= retries; attempt++) {
    attempts++;
    try {
      const response = await fn();
      lastResponse = response;
      const status = response?.status() ?? null;
      statuses.push(status);
      if (status !== null && status >= 500 && attempt < retries) {
        log(`${label}: HTTP ${status}; retrying (${attempt + 1}/${retries})`);
        await sleep(delayMs);
        continue;
      }
      return { response, attempts, statuses, lastError: null };
    } catch (err) {
      lastError = err;
      statuses.push(null);
      if (attempt >= retries) break;
      log(`${label}: ${truncate(err?.message || String(err), 160)}; retrying (${attempt + 1}/${retries})`);
      await sleep(delayMs);
    }
  }
  return { response: lastResponse, attempts, statuses, lastError };
}

export async function recordAttempt({ scenario, scenarioPath, outDir, cwd = process.cwd(), options = {}, log = () => {} }) {
  if (!scenario || typeof scenario !== 'object') throw new Error('Invalid scenario');
  if (!scenario.app?.url) throw new Error('Scenario must define app.url');
  if (!Array.isArray(scenario.actions) || scenario.actions.length === 0) throw new Error('Scenario must define a non-empty actions array');
  const resolvedOut = ensureDir(path.resolve(outDir));
  const screenshotsDir = ensureDir(path.join(resolvedOut, 'screenshots'));
  const videoMode = options.videoMode || scenario.video?.mode || 'frames';
  if (!['frames', 'native'].includes(videoMode)) throw new Error(`Unknown video mode: ${videoMode}`);
  const width = Number(scenario.video?.width || DEFAULT_VIEWPORT.width);
  const height = Number(scenario.video?.height || DEFAULT_VIEWPORT.height);
  const fps = Math.max(1, Math.min(30, Number(scenario.video?.fps || options.fps || 10) || 10));
  const startedAt = new Date().toISOString();
  const runId = scenario.runId || options.runId || null;

  const evidence = {
    schema: 'proofloop.evidence.v1',
    runId,
    scenario: scenario.name || path.basename(scenarioPath || 'scenario'),
    scenarioDescription: scenario.description || null,
    appUrl: sanitizeUrl(scenario.app.url),
    startedAt,
    durationMs: 0,
    video: { mode: videoMode, width, height, fps, file: 'video.mp4', durationMs: null, size: null },
    browser: {},
    steps: [],
    keyframes: [],
    console: [],
    pageErrors: [],
    network: [],
    deadClicks: [],
    checks: [],
    errors: [],
    truncated: { console: 0, pageErrors: 0, network: 0, deadClicks: 0 },
    recorder: {
      node: process.version,
      platform: process.platform,
      playwright: 'playwright',
      cwd: path.resolve(cwd),
    },
  };

  let server = null;
  let browser = null;
  let context = null;
  let page = null;
  let grabber = null;
  let t0 = null;
  const pendingResponses = [];
  const requestStarts = new Map();
  let nativeVideoDir = null;
  let nativeWebmPath = null;
  let nativeT0 = null;
  const phaseT0 = Date.now();
  const phase = (label) => log(`[+${Date.now() - phaseT0}ms] ${label}`);
  let currentLabel = scenario.name || 'ProofLoop walkthrough';

  try {
    server = await startAppServer(scenario.app, resolvedOut, cwd, log);
    phase('app server ready');

    const executablePath = findChromeExecutable(options.chrome);
    const launchArgs = ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'];
    log(`launching Chromium (${executablePath || 'playwright bundled'}) headless=${options.headless !== false}`);
    browser = await launchChromiumWithRetry(chromium, {
      executablePath,
      headless: options.headless !== false,
      args: launchArgs,
    }, log);
    phase(`browser launched (${executablePath || 'playwright-bundled'})`);
    evidence.browser = {
      version: browser.version(),
      executablePath: executablePath || 'playwright-bundled',
      headless: options.headless !== false,
      localBridge: false,
    };

    const contextOptions = {
      viewport: { width, height },
      deviceScaleFactor: 1,
    };
    if (videoMode === 'native') {
      nativeVideoDir = ensureDir(path.join(resolvedOut, '.native-video'));
      contextOptions.recordVideo = { dir: nativeVideoDir, size: { width, height } };
    }
    context = await browser.newContext(contextOptions);
    const bridgeEnabled = options.bridge === true
      || (options.bridge !== false && scenario.app?.bridge !== false && isLoopbackUrl(scenario.app.url));
    let bridge = null;
    if (bridgeEnabled) {
      bridge = await installLocalBridge(context, scenario.app.url, log);
      evidence.browser.localBridge = true;
    }
    page = await context.newPage();
    if (videoMode === 'native') nativeT0 = Date.now();
    page.setDefaultTimeout(15000);
    page.setDefaultNavigationTimeout(20000);

    page.on('crash', () => {
      const base = videoMode === 'native' ? nativeT0 : t0;
      const message = 'Page crashed (renderer process terminated)';
      pushLimited(evidence, 'pageErrors', { tMs: base ? Date.now() - base : 0, message, stack: null });
      evidence.errors.push({ stepId: 'page', tMs: base ? Date.now() - base : 0, message });
    });

    page.on('console', (msg) => {
      const base = videoMode === 'native' ? nativeT0 : t0;
      pushLimited(evidence, 'console', {
        tMs: base ? Date.now() - base : 0,
        type: msg.type(),
        text: truncate(msg.text(), 1200),
        location: msg.location(),
      });
    });
    page.on('pageerror', (err) => {
      const base = videoMode === 'native' ? nativeT0 : t0;
      pushLimited(evidence, 'pageErrors', {
        tMs: base ? Date.now() - base : 0,
        message: truncate(err?.message || String(err), 1500),
        stack: err?.stack ? truncate(err.stack, 2500) : null,
      });
    });
    page.on('request', (req) => {
      const base = videoMode === 'native' ? nativeT0 : t0;
      const tMs = base ? Date.now() - base : 0;
      const tracked = req.resourceType() === 'document' || req.url().includes('/api/');
      const startInfo = { tMs, startedAt: Date.now(), index: -1 };
      if (tracked) {
        const safeUrl = sanitizeUrl(req.url());
        const entry = {
          tMs, method: req.method(), url: safeUrl,
          path: (() => { try { return new URL(req.url()).pathname; } catch { return safeUrl; } })(),
          resourceType: req.resourceType(), status: null, ok: null, failure: null,
          durationMs: null, requestBody: sanitizeBody(req.postData()), responseBody: null,
          pending: true,
        };
        if (pushLimited(evidence, 'network', entry)) startInfo.index = evidence.network.length - 1;
      }
      requestStarts.set(req, startInfo);
    });
    page.on('response', (res) => {
      const req = res.request();
      const startInfo = requestStarts.get(req);
      if (!startInfo || startInfo.index === -1) return;
      const isApi = req.url().includes('/api/');
      const p = (async () => {
        let body = null;
        if (isApi) {
          try { body = sanitizeBody(await res.text()); } catch { body = null; }
        }
        const entry = evidence.network[startInfo.index];
        if (!entry) return;
        Object.assign(entry, {
          status: res.status(),
          ok: res.ok(),
          failure: null,
          durationMs: Date.now() - startInfo.startedAt,
          responseBody: body,
          pending: false,
        });
      })();
      pendingResponses.push(p);
    });
    page.on('requestfailed', (req) => {
      const startInfo = requestStarts.get(req);
      if (!startInfo || startInfo.index === -1) return;
      const entry = evidence.network[startInfo.index];
      if (!entry || entry.status !== null) return; // a real response already recorded; ignore post-navigation aborts
      Object.assign(entry, {
        failure: req.failure()?.errorText || 'request failed',
        ok: false,
        durationMs: Date.now() - startInfo.startedAt,
        pending: false,
      });
    });

    if (videoMode === 'frames') {
      grabber = new FrameGrabber(page, path.join(resolvedOut, '.frames'), {
        fps,
        overlayProvider: () => ({ label: currentLabel }),
      });
      t0 = grabber.start();
    } else {
      t0 = nativeT0;
    }

    let keyframeCounter = 0;
    const now = () => Date.now() - t0;
    const getViewport = () => page.viewportSize() || { width, height };

    const captureCheckpoint = async (action, step, label) => {
      const name = safeName(action.checkpoint || action.name || step.id || `step-${step.index}`);
      const rel = `screenshots/${name}.jpg`;
      const file = path.join(screenshotsDir, `${name}.jpg`);
      const tMs = now();
      await updateOverlay(page, label || step.label, tMs);
      let ok = false;
      if (grabber) ok = await grabber.checkpoint(file);
      else {
        try { await page.screenshot({ path: file, type: 'jpeg', quality: 88, timeout: 6000, caret: 'initial' }); ok = true; } catch { ok = false; }
      }
      if (!ok) return null;
      keyframeCounter++;
      const kf = {
        id: `K${keyframeCounter}`,
        stepId: step.id || `step-${step.index}`,
        label: label || step.label || '',
        tMs,
        file: rel,
      };
      evidence.keyframes.push(kf);
      return rel;
    };

    for (let i = 0; i < scenario.actions.length; i++) {
      const action = scenario.actions[i];
      const index = i + 1;
      const step = {
        index,
        id: action.id || `step-${index}`,
        label: action.label || `${action.type}${action.selector ? ' ' + action.selector : ''}${action.path ? ' ' + action.path : ''}`,
        action: describeAction(action),
        tMs: now(),
        endedAtMs: null,
        url: null,
        title: null,
        viewport: getViewport(),
        dom: null,
        screenshot: null,
        note: null,
        result: null,
        error: null,
      };
      const stepStart = Date.now();
      try {
        await updateOverlay(page, step.label, now());
        switch (action.type) {
          case 'goto': {
            const url = resolveUrl(scenario.app.url, action.path || action.url || '/');
            const retryCfg = navRetrySettings(scenario, action);
            const nav = await runNavigationWithRetry(
              () => page.goto(url, { waitUntil: action.waitUntil || 'domcontentloaded', timeout: action.timeoutMs || 20000 }),
              { ...retryCfg, log, label: `goto ${url}` },
            );
            if (nav.lastError) throw nav.lastError;
            await page.waitForTimeout(action.settleMs ?? 400);
            step.result = {
              finalUrl: sanitizeUrl(page.url()),
              status: nav.response?.status() ?? null,
              attempts: nav.attempts,
              statuses: nav.statuses,
            };
            break;
          }
          case 'fill': {
            const locator = page.locator(action.selector).first();
            const timeout = action.timeoutMs || 4000;
            await locator.waitFor({ state: 'visible', timeout });
            const type = await locator.getAttribute('type').catch(() => null);
            const isPassword = action.mask === true
              || /password/i.test(type || '')
              || SENSITIVE_KEY_RE.test(String(action.selector || ''));
            const value = String(action.value ?? '');
            if (isPassword) {
              step.action.value = '••••••••';
              step.action.masked = true;
            }
            if (action.delayMs === 0) {
              await locator.fill(value, { timeout });
            } else {
              await locator.click({ timeout });
              await locator.fill('', { timeout });
              if (value.length) await locator.pressSequentially(value, { delay: action.delayMs ?? 45 });
            }
            step.action.value = isPassword ? '••••••••' : value;
            step.result = { filled: true, masked: isPassword, length: value.length };
            await page.waitForTimeout(action.settleMs ?? 150);
            break;
          }
          case 'click': {
            const locator = page.locator(action.selector).first();
            const timeout = action.timeoutMs || 5000;
            if (action.optional) {
              const optionalWaitMs = Number(action.optionalWaitMs || 0);
              if (optionalWaitMs > 0) await locator.waitFor({ state: 'visible', timeout: optionalWaitMs }).catch(() => {});
            } else {
              await locator.waitFor({ state: 'visible', timeout });
            }
            const count = await locator.count();
            const visible = count > 0 ? await locator.isVisible().catch(() => false) : false;
            if (!visible) {
              if (action.optional) {
                step.result = { clicked: false, skipped: true, reason: 'selector not found or not visible' };
                step.note = 'Optional click target was absent in this app state.';
                break;
              }
              throw new Error(`Click target not found or not visible: ${action.selector}`);
            }
            const beforeUrlRaw = page.url();
            const before = { url: sanitizeUrl(beforeUrlRaw), text: (await snapshotDom(page))?.visibleText || '', net: evidence.network.length, consoleErrors: evidence.console.filter((c) => c.type === 'error').length, pageErrors: evidence.pageErrors.length };
            await flashClick(page, locator);
            await armMutations(page);
            const clickT = now();
            await locator.click({ timeout });
            if (action.detectDeadClick !== false) {
              await page.waitForTimeout(action.deadClickWaitMs ?? 450);
              const afterDom = await snapshotDom(page);
              const afterUrlRaw = page.url();
              const after = {
                url: sanitizeUrl(afterUrlRaw),
                text: afterDom?.visibleText || '',
                mutations: await page.evaluate(() => window.__plMutations ?? 0).catch(() => -1),
                net: evidence.network.length,
                consoleErrors: evidence.console.filter((c) => c.type === 'error').length,
                pageErrors: evidence.pageErrors.length,
              };
              const changed = afterUrlRaw !== beforeUrlRaw
                || after.mutations > 0
                || after.net > before.net
                || after.consoleErrors > before.consoleErrors
                || after.pageErrors > before.pageErrors
                || after.text !== before.text;
              step.result = { clicked: true, clickedAtMs: clickT, urlBefore: before.url, urlAfter: after.url, urlChanged: afterUrlRaw !== beforeUrlRaw, mutations: after.mutations, networkEvents: after.net - before.net, newConsoleErrors: after.consoleErrors - before.consoleErrors, newPageErrors: after.pageErrors - before.pageErrors, textChanged: after.text !== before.text, deadClick: !changed };
              if (!changed) {
                pushLimited(evidence, 'deadClicks', {
                  stepId: step.id,
                  selector: action.selector,
                  label: step.label,
                  tMs: clickT,
                  reason: 'No DOM mutation, URL change, network activity, or console change within the observation window after click.',
                });
              }
            } else {
              step.result = { clicked: true, clickedAtMs: clickT, deadClick: null };
            }
            await page.waitForTimeout(action.settleMs ?? 250);
            break;
          }
          case 'press': {
            if (action.selector) await page.locator(action.selector).first().press(action.key, { timeout: action.timeoutMs || 4000 });
            else await page.keyboard.press(action.key);
            await page.waitForTimeout(action.settleMs ?? 250);
            step.result = { pressed: action.key };
            break;
          }
          case 'wait': {
            await page.waitForTimeout(action.ms ?? 500);
            step.result = { waitedMs: action.ms ?? 500 };
            break;
          }
          case 'waitFor': {
            try {
              await page.locator(action.selector).first().waitFor({ state: action.state || 'visible', timeout: action.timeoutMs ?? 3000 });
              step.result = { matched: true, selector: action.selector, state: action.state || 'visible' };
            } catch (err) {
              step.result = { matched: false, selector: action.selector, state: action.state || 'visible', error: truncate(err?.message, 300) };
              step.note = 'waitFor timed out: selector did not reach the expected state.';
            }
            break;
          }
          case 'reload': {
            const retryCfg = navRetrySettings(scenario, action);
            const nav = await runNavigationWithRetry(
              () => page.reload({ waitUntil: action.waitUntil || 'domcontentloaded', timeout: action.timeoutMs || 20000 }),
              { ...retryCfg, log, label: 'reload' },
            );
            if (nav.lastError) throw nav.lastError;
            await page.waitForTimeout(action.settleMs ?? 600);
            step.result = {
              finalUrl: sanitizeUrl(page.url()),
              status: nav.response?.status() ?? null,
              attempts: nav.attempts,
              statuses: nav.statuses,
            };
            break;
          }
          case 'goBack': {
            const resp = await page.goBack({ waitUntil: 'domcontentloaded', timeout: action.timeoutMs || 10000 }).catch(() => null);
            await page.waitForTimeout(action.settleMs ?? 500);
            step.result = { wentBack: Boolean(resp), finalUrl: sanitizeUrl(page.url()), status: resp?.status() ?? null };
            break;
          }
          case 'setViewport': {
            await page.setViewportSize({ width: Number(action.width), height: Number(action.height) });
            await page.waitForTimeout(action.settleMs ?? 400);
            step.result = { viewport: getViewport() };
            break;
          }
          case 'screenshot': {
            step.result = { screenshotOnly: true };
            break;
          }
          default:
            throw new Error(`Unsupported action type: ${action.type}`);
        }
      } catch (err) {
        step.error = truncate(err?.message || String(err), 600);
        step.note = step.note || 'Action failed during recording; remaining steps continued.';
        if (action.type === 'fill') {
          step.action.value = '••••••••';
          step.action.masked = true;
        }
        evidence.errors.push({ stepId: step.id, tMs: now(), message: step.error });
      }

      step.endedAtMs = now();
      step.viewport = getViewport();
      const dom = await snapshotDom(page);
      if (dom && dom.url) dom.url = sanitizeUrl(dom.url);
      step.dom = dom;
      step.url = dom?.url || (() => { try { return sanitizeUrl(page.url()); } catch { return null; } })();
      step.title = dom?.title || null;
      if (action.check === 'no-horizontal-overflow' && dom) {
        evidence.checks.push({
          name: 'no-horizontal-overflow',
          stepId: step.id,
          passed: !dom.horizontalOverflow,
          tMs: step.tMs,
          detail: `viewport=${step.viewport.width}x${step.viewport.height}, scrollWidth=${dom.scrollWidth}, innerWidth=${dom.innerWidth}`,
        });
      }
      if (action.checkpoint || action.type === 'screenshot') {
        const captureAction = action.checkpoint ? action : { ...action, checkpoint: action.name || action.checkpoint || step.id };
        step.screenshot = await captureCheckpoint(captureAction, step, action.checkpointLabel || step.label);
      }
      step.durationMs = Date.now() - stepStart;
      evidence.steps.push(step);
      log(`step ${String(index).padStart(2, '0')} ${step.label}${step.error ? ' [ERROR]' : ''}${step.result?.deadClick ? ' [DEAD CLICK]' : ''}`);
    }

    // Let trailing network handlers settle, then stop capturing.
    await page.waitForTimeout(200);
    if (grabber) {
      const frames = await grabber.stop();
      phase(`frame capture stopped (${frames.length} frames, ${grabber.failures} failed)`);
      evidence.video.frameCount = frames.length;
      evidence.video.frameFailures = grabber.failures;
      evidence.video.fps = fps;
      evidence.video.width = width;
      evidence.video.height = height;
      evidence.durationMs = now();
      await Promise.race([Promise.allSettled(pendingResponses), sleep(2000)]);
      markUnfinishedNetwork(evidence);
      phase('pending network responses settled');
      await context.close();
      context = null;
      phase('browser context closed');
      await browser.close();
      browser = null;
      phase('browser closed');
      const videoInfo = await stitchFramesToMp4({
        frames,
        outFile: path.join(resolvedOut, 'video.mp4'),
        width, height, fps,
        durationMs: evidence.durationMs,
        log,
      });
      phase(`video assembled (${videoInfo.durationMs}ms, ${Math.round((videoInfo.size || 0) / 1024)}KB)`);
      evidence.video = { ...evidence.video, ...videoInfo, file: 'video.mp4', mode: 'frames+ffmpeg' };
      if (!options.keepFrames) fs.rmSync(path.join(resolvedOut, '.frames'), { recursive: true, force: true });
    } else {
      evidence.durationMs = now();
      await Promise.race([Promise.allSettled(pendingResponses), sleep(2000)]);
      markUnfinishedNetwork(evidence);
      const videoHandle = page.video();
      await context.close();
      context = null;
      if (videoHandle) {
        nativeWebmPath = await videoHandle.path().catch(() => null);
      }
      await browser.close();
      browser = null;
      if (!nativeWebmPath || !exists(nativeWebmPath)) {
        const files = exists(nativeVideoDir) ? fs.readdirSync(nativeVideoDir).filter((f) => f.endsWith('.webm')) : [];
        if (files.length) nativeWebmPath = path.join(nativeVideoDir, files[0]);
      }
      if (!nativeWebmPath) throw new Error('Playwright native video recording produced no webm file');
      const videoInfo = await convertWebmToMp4({
        inFile: nativeWebmPath,
        outFile: path.join(resolvedOut, 'video.mp4'),
        width, height, fps: 25,
        log,
      });
      evidence.video = { ...evidence.video, ...videoInfo, file: 'video.mp4', mode: 'playwright-native+ffmpeg' };
      if (!options.keepNative) fs.rmSync(nativeVideoDir, { recursive: true, force: true });
    }

    finalizePendingNetwork(evidence);

    // Sort event logs by timestamp and drop internal pending flag.
    evidence.network = evidence.network
      .map(({ pending, unfinishedAtStop, ...rest }) => rest)
      .sort((a, b) => a.tMs - b.tMs);
    evidence.console.sort((a, b) => a.tMs - b.tMs);
    evidence.pageErrors.sort((a, b) => a.tMs - b.tMs);

    writeJson(path.join(resolvedOut, 'evidence.json'), evidence);
    log(`recording complete: ${evidence.steps.length} steps, ${evidence.keyframes.length} keyframes, ${evidence.console.length} console lines, ${evidence.network.length} network events, video ${evidence.video.durationMs}ms (${Math.round((evidence.video.size || 0) / 1024)}KB)`);
    return { evidence, outDir: resolvedOut, evidenceFile: path.join(resolvedOut, 'evidence.json') };
  } catch (err) {
    try { if (grabber) await grabber.stop(); } catch {}
    try { if (context) await context.close(); } catch {}
    try { if (browser) await browser.close(); } catch {}
    try {
      const base = videoMode === 'native' ? nativeT0 : t0;
      evidence.durationMs = base ? Date.now() - base : 0;
      const message = truncate(err?.message || String(err), 1500);
      evidence.errors.push({ stepId: 'recorder', tMs: evidence.durationMs, message });
      finalizePendingNetwork(evidence);
      evidence.network = evidence.network.map(({ pending, unfinishedAtStop, ...rest }) => rest).sort((a, b) => a.tMs - b.tMs);
      evidence.console.sort((a, b) => a.tMs - b.tMs);
      evidence.pageErrors.sort((a, b) => a.tMs - b.tMs);
      writeJson(path.join(resolvedOut, 'evidence.json'), evidence);
    } catch { /* best-effort partial evidence */ }
    throw err;
  } finally {
    try { if (server) await server.stop(); } catch {}
  }
}

function isLoopbackUrl(rawUrl) {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]' || host.endsWith('.localhost');
  } catch {
    return false;
  }
}

/**
 * Bridge loopback app URLs through Node's fetch.
 *
 * Some Chromium builds (including the Hatch VM's sandboxed Chromium, which runs
 * in a network namespace with no route to the host loopback) block or fail
 * direct http://127.0.0.1 navigations. Intercepting requests in Playwright and
 * fulfilling them from a real HTTP request to the app server preserves HTTP
 * status codes, bodies, console errors, and request/response events while
 * letting the browser run fully sandboxed. Non-loopback URLs are not bridged.
 */
function parseSetCookieHeader(raw, requestUrl) {
  const parts = String(raw || '').split(';').map((x) => x.trim()).filter(Boolean);
  if (!parts.length) return null;
  const first = parts.shift();
  const eq = first.indexOf('=');
  if (eq <= 0) return null;
  let u;
  try { u = new URL(requestUrl); } catch { return null; }
  const cookie = {
    name: first.slice(0, eq).trim(),
    value: first.slice(eq + 1).trim(),
    domain: u.hostname,
    path: '/',
  };
  for (const attr of parts) {
    const i = attr.indexOf('=');
    const key = (i === -1 ? attr : attr.slice(0, i)).trim().toLowerCase();
    const val = i === -1 ? '' : attr.slice(i + 1).trim();
    if (key === 'path' && val) cookie.path = val;
    else if (key === 'domain' && val) cookie.domain = val.replace(/^\./, '');
    else if (key === 'expires' && val) {
      const t = Date.parse(val);
      if (Number.isFinite(t)) cookie.expires = Math.floor(t / 1000);
    } else if (key === 'max-age' && val !== '') {
      const sec = Number(val);
      if (Number.isFinite(sec)) cookie.expires = Math.floor(Date.now() / 1000) + sec;
    } else if (key === 'httponly') cookie.httpOnly = true;
    else if (key === 'secure') cookie.secure = true;
    else if (key === 'samesite' && val) {
      const s = val.toLowerCase();
      cookie.sameSite = s === 'none' ? 'None' : s === 'strict' ? 'Strict' : 'Lax';
    }
  }
  return cookie;
}

function updateCookieHeader(cookieHeader, setCookies) {
  const jar = new Map();
  for (const part of String(cookieHeader || '').split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) jar.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim());
  }
  for (const raw of setCookies) {
    const first = String(raw || '').split(';')[0];
    const eq = first.indexOf('=');
    if (eq > 0) jar.set(first.slice(0, eq).trim(), first.slice(eq + 1).trim());
  }
  return Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
}

async function addCookiesToContext(context, cookieRecords, log) {
  if (!cookieRecords.length) return;
  const parsed = [];
  for (const { raw, url } of cookieRecords) {
    const cookie = parseSetCookieHeader(raw, url);
    if (cookie) parsed.push(cookie);
  }
  if (!parsed.length) return;
  try {
    await context.addCookies(parsed);
  } catch (err) {
    log(`local bridge cookie warning: ${err?.message || err}`);
    for (const cookie of parsed) {
      try { await context.addCookies([cookie]); } catch { /* ignore a single bad cookie */ }
    }
  }
}

function filterRequestHeaders(headers) {
  const out = {};
  const drop = new Set(['host', 'content-length', 'accept-encoding', 'connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'proxy-connection', 'te']);
  for (const [k, v] of Object.entries(headers || {})) {
    if (!drop.has(k.toLowerCase())) out[k] = v;
  }
  return out;
}

async function fetchWithTransportRetry(url, opts, { retries = 2, timeoutMs = null } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const signal = timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined;
      return await fetch(url, { ...opts, ...(signal ? { signal } : {}) });
    } catch (err) {
      lastErr = err;
      if (attempt >= retries) break;
      await sleep(150 * (attempt + 1));
    }
  }
  throw lastErr;
}

/**
 * Bridge loopback app URLs through Node's fetch.
 *
 * Some Chromium builds (including the Hatch VM's sandboxed Chromium, which runs
 * in a network namespace with no route to the host loopback) block or fail
 * direct http://127.0.0.1 navigations. Intercepting requests in Playwright and
 * fulfilling them from a real HTTP request to the app server preserves HTTP
 * status codes, bodies, console errors, and request/response events while
 * letting the browser run fully sandboxed. Non-loopback URLs are not bridged.
 */
async function installLocalBridge(context, appUrl, log) {
  const base = String(appUrl).replace(/\/+$/, '');
  let origin;
  try { origin = new URL(base).origin; } catch { origin = base; }
  const bridgeTimeoutMs = Number(process.env.PROOFLOOP_BRIDGE_TIMEOUT_MS) > 0
    ? Number(process.env.PROOFLOOP_BRIDGE_TIMEOUT_MS)
    : 60000;
  let count = 0;
  await context.route(`${base}/**`, async (route) => {
    const req = route.request();
    try {
      let currentUrl = req.url();
      let method = req.method();
      let body = req.postData();
      let headers = filterRequestHeaders(req.headers());
      const cookiesForContext = [];
      let finalRes = null;
      let finalBody = null;
      for (let hop = 0; hop <= 5; hop++) {
        const res = await fetchWithTransportRetry(currentUrl, {
          method,
          headers,
          redirect: 'manual',
          ...(body !== null && !['GET', 'HEAD'].includes(method) ? { body } : {}),
        }, { timeoutMs: bridgeTimeoutMs });
        const resUrl = currentUrl;
        const setCookies = typeof res.headers.getSetCookie === 'function'
          ? res.headers.getSetCookie()
          : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')] : []);
        for (const raw of setCookies) cookiesForContext.push({ raw, url: resUrl });
        const location = res.headers.get('location');
        const isRedirect = [301, 302, 303, 307, 308].includes(res.status) && location;
        if (isRedirect) {
          let nextUrl;
          try { nextUrl = new URL(location, resUrl).toString(); } catch { nextUrl = null; }
          // Only follow redirects that stay on the bridged loopback origin;
          // external redirects are handed back to the browser as-is.
          if (nextUrl && new URL(nextUrl).origin === origin) {
            if (req.isNavigationRequest() && req.resourceType() === 'document') {
              // Playwright does not re-route a redirect issued by route.fulfill, so
              // bounce top-level navigations through a tiny client-side redirect page.
              // The browser then requests the final URL through the bridge and keeps
              // the correct address in the URL bar (history, refresh, guards).
              await addCookiesToContext(context, cookiesForContext, log);
              const safeNext = JSON.stringify(nextUrl).replace(/</g, '\\u003c');
              const html = `<!doctype html><html><head><meta charset="utf-8"><script>location.replace(${safeNext});</script></head><body>Redirecting to ${nextUrl.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')}</body></html>`;
              count++;
              await route.fulfill({ status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }, body: html });
              return;
            }
            if (setCookies.length) headers = { ...headers, cookie: updateCookieHeader(headers.cookie, setCookies) };
            if (res.status === 303 || ((res.status === 301 || res.status === 302) && !['GET', 'HEAD'].includes(method))) {
              method = 'GET';
              body = null;
              delete headers['content-type'];
              delete headers['content-length'];
            }
            currentUrl = nextUrl;
            continue;
          }
        }
        finalRes = res;
        finalBody = Buffer.from(await res.arrayBuffer());
        break;
      }
      if (!finalRes) throw new Error('Too many redirects');
      await addCookiesToContext(context, cookiesForContext, log);
      const respHeaders = {};
      finalRes.headers.forEach((value, key) => {
        const lower = key.toLowerCase();
        if (!['content-encoding', 'transfer-encoding', 'connection', 'content-length', 'set-cookie', 'keep-alive'].includes(lower)) {
          respHeaders[key] = value;
        }
      });
      count++;
      await route.fulfill({ status: finalRes.status, headers: respHeaders, body: finalBody });
    } catch (err) {
      log(`local bridge error for ${req.method()} ${req.url()}: ${err?.message || err}`);
      await route.abort('failed').catch(() => {});
    }
  });
  log(`local bridge enabled for ${base}/** (loopback app served via Node fetch)`);
  return { get count() { return count; } };
}

async function armMutations(page) {
  try {
    await page.evaluate(() => {
      window.__plMutations = 0;
      try { window.__plObserver?.disconnect(); } catch {}
      const ownSelector = '#__proofloop_overlay, #__proofloop_click, #__proofOverlayStyle';
      const isOwn = (node) => {
        if (!node) return false;
        const el = node.nodeType === 1 ? node : node.parentElement;
        if (!el) return false;
        if (el.id === '__proofloop_overlay' || el.id === '__proofloop_click' || el.id === '__proofOverlayStyle') return true;
        return typeof el.closest === 'function' && Boolean(el.closest(ownSelector));
      };
      window.__plObserver = new MutationObserver((muts) => {
        for (const m of muts) {
          if (isOwn(m.target)) continue;
          if (m.type === 'childList') {
            const nodes = [...m.addedNodes, ...m.removedNodes];
            if (nodes.length && nodes.every(isOwn)) continue;
          }
          window.__plMutations += 1;
        }
      });
      window.__plObserver.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    });
  } catch { /* ignore */ }
}
