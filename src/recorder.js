import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { ensureDir, exists, formatClock, readJson, sleep, truncate, writeJson } from './util.js';
import { convertWebmToMp4, stitchFramesToMp4 } from './video.js';

const DEFAULT_VIEWPORT = { width: 1280, height: 720 };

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

function sanitizeBody(text, { redactKeys = /pass(word)?|secret|token|authorization/i } = {}) {
  if (text === null || text === undefined || text === '') return null;
  const raw = String(text);
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      const scrub = (value) => {
        if (Array.isArray(value)) return value.map(scrub);
        if (value && typeof value === 'object') {
          const out = {};
          for (const [k, v] of Object.entries(value)) {
            if (redactKeys.test(k) && typeof v === 'string') out[k] = `<redacted:${v.length}chars>`;
            else out[k] = scrub(v);
          }
          return out;
        }
        return value;
      };
      return truncate(JSON.stringify(scrub(parsed)), 900);
    }
  } catch { /* not JSON */ }
  return truncate(raw, 500);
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
      const text = (body?.innerText || '').replace(/\s+/g, ' ').trim();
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
            await this.page.screenshot({ path: file, type: 'jpeg', quality: this.quality, timeout: 2500, animations: 'allow' });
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
        await this.page.screenshot({ path: file, type: 'jpeg', quality: 88, timeout: 6000, animations: 'allow' });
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
  for (const key of ['selector', 'path', 'url', 'key', 'name', 'width', 'height', 'ms', 'optional', 'check']) {
    if (action[key] !== undefined) a[key] = action[key];
  }
  if (action.type === 'fill') {
    a.value = action.mask ? '••••••••' : String(action.value ?? '');
  }
  return a;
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
  const fps = Number(scenario.video?.fps || options.fps || 10);
  const startedAt = new Date().toISOString();
  const runId = scenario.runId || options.runId || null;

  const evidence = {
    schema: 'proofloop.evidence.v1',
    runId,
    scenario: scenario.name || path.basename(scenarioPath || 'scenario'),
    scenarioDescription: scenario.description || null,
    appUrl: scenario.app.url,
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
  const nativeT0 = Date.now();
  const phaseT0 = Date.now();
  const phase = (label) => log(`[+${Date.now() - phaseT0}ms] ${label}`);
  let currentLabel = scenario.name || 'ProofLoop walkthrough';

  try {
    server = await startAppServer(scenario.app, resolvedOut, cwd, log);
    phase('app server ready');

    const executablePath = findChromeExecutable(options.chrome);
    const launchArgs = ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'];
    log(`launching Chromium (${executablePath || 'playwright bundled'}) headless=${options.headless !== false}`);
    browser = await chromium.launch({
      executablePath,
      headless: options.headless !== false,
      args: launchArgs,
    });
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
    page.setDefaultTimeout(15000);
    page.setDefaultNavigationTimeout(20000);

    page.on('console', (msg) => {
      const base = videoMode === 'native' ? nativeT0 : t0;
      evidence.console.push({
        tMs: base ? Date.now() - base : 0,
        type: msg.type(),
        text: truncate(msg.text(), 1200),
        location: msg.location(),
      });
    });
    page.on('pageerror', (err) => {
      const base = videoMode === 'native' ? nativeT0 : t0;
      evidence.pageErrors.push({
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
        startInfo.index = evidence.network.length;
        evidence.network.push({
          tMs, method: req.method(), url: req.url(),
          path: (() => { try { return new URL(req.url()).pathname; } catch { return req.url(); } })(),
          resourceType: req.resourceType(), status: null, ok: null, failure: null,
          durationMs: null, requestBody: sanitizeBody(req.postData()), responseBody: null,
          pending: true,
        });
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
        try { await page.screenshot({ path: file, type: 'jpeg', quality: 88, timeout: 6000 }); ok = true; } catch { ok = false; }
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
            const resp = await page.goto(url, { waitUntil: action.waitUntil || 'domcontentloaded', timeout: action.timeoutMs || 20000 });
            await page.waitForTimeout(action.settleMs ?? 400);
            step.result = { finalUrl: page.url(), status: resp?.status() ?? null };
            break;
          }
          case 'fill': {
            const locator = page.locator(action.selector).first();
            await locator.waitFor({ state: 'visible', timeout: action.timeoutMs || 4000 });
            const type = await locator.getAttribute('type').catch(() => null);
            const isPassword = action.mask === true || /password/i.test(type || '') || /password/i.test(action.selector || '');
            const value = String(action.value ?? '');
            if (action.delayMs === 0) {
              await locator.fill(value);
            } else {
              await locator.click();
              await locator.fill('');
              if (value.length) await locator.pressSequentially(value, { delay: action.delayMs ?? 45 });
            }
            step.action.value = isPassword ? '••••••••' : value;
            step.result = { filled: true, masked: isPassword, length: value.length };
            await page.waitForTimeout(action.settleMs ?? 150);
            break;
          }
          case 'click': {
            const locator = page.locator(action.selector).first();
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
            const before = { url: page.url(), text: (await snapshotDom(page))?.visibleText || '', net: evidence.network.length, consoleErrors: evidence.console.filter((c) => c.type === 'error').length, pageErrors: evidence.pageErrors.length };
            await armMutations(page);
            await flashClick(page, locator);
            const clickT = now();
            await locator.click({ timeout: action.timeoutMs || 5000 });
            if (action.detectDeadClick !== false) {
              await page.waitForTimeout(action.deadClickWaitMs ?? 450);
              const afterDom = await snapshotDom(page);
              const after = {
                url: page.url(),
                text: afterDom?.visibleText || '',
                mutations: await page.evaluate(() => window.__plMutations ?? 0).catch(() => -1),
                net: evidence.network.length,
                consoleErrors: evidence.console.filter((c) => c.type === 'error').length,
                pageErrors: evidence.pageErrors.length,
              };
              const changed = after.url !== before.url
                || after.mutations > 0
                || after.net > before.net
                || after.consoleErrors > before.consoleErrors
                || after.pageErrors > before.pageErrors
                || after.text !== before.text;
              step.result = { clicked: true, clickedAtMs: clickT, urlBefore: before.url, urlAfter: after.url, urlChanged: after.url !== before.url, mutations: after.mutations, networkEvents: after.net - before.net, newConsoleErrors: after.consoleErrors - before.consoleErrors, newPageErrors: after.pageErrors - before.pageErrors, textChanged: after.text !== before.text, deadClick: !changed };
              if (!changed) {
                evidence.deadClicks.push({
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
            const resp = await page.reload({ waitUntil: action.waitUntil || 'domcontentloaded', timeout: action.timeoutMs || 20000 });
            await page.waitForTimeout(action.settleMs ?? 600);
            step.result = { finalUrl: page.url(), status: resp?.status() ?? null };
            break;
          }
          case 'goBack': {
            const resp = await page.goBack({ waitUntil: 'domcontentloaded', timeout: action.timeoutMs || 10000 }).catch(() => null);
            await page.waitForTimeout(action.settleMs ?? 500);
            step.result = { wentBack: Boolean(resp), finalUrl: page.url(), status: resp?.status() ?? null };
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
        evidence.errors.push({ stepId: step.id, tMs: now(), message: step.error });
      }

      step.endedAtMs = now();
      step.viewport = getViewport();
      const dom = await snapshotDom(page);
      step.dom = dom;
      step.url = dom?.url || (() => { try { return page.url(); } catch { return null; } })();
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
      if (action.checkpoint) {
        step.screenshot = await captureCheckpoint(action, step, action.checkpointLabel || step.label);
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

    // Sort event logs by timestamp and drop internal pending flag.
    evidence.network = evidence.network
      .map(({ pending, ...rest }) => rest)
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
async function installLocalBridge(context, appUrl, log) {
  const base = String(appUrl).replace(/\/+$/, '');
  let count = 0;
  await context.route(`${base}/**`, async (route) => {
    const req = route.request();
    try {
      const headers = { ...req.headers() };
      delete headers.host;
      delete headers['content-length'];
      delete headers['accept-encoding'];
      const opts = { method: req.method(), headers, redirect: 'manual' };
      const post = req.postData();
      if (post !== null && !['GET', 'HEAD'].includes(req.method())) opts.body = post;
      const res = await fetch(req.url(), opts);
      const body = Buffer.from(await res.arrayBuffer());
      const respHeaders = {};
      res.headers.forEach((value, key) => {
        if (!['content-encoding', 'transfer-encoding', 'connection', 'content-length'].includes(key.toLowerCase())) {
          respHeaders[key] = value;
        }
      });
      count++;
      await route.fulfill({ status: res.status, headers: respHeaders, body });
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
      window.__plObserver = new MutationObserver((muts) => { window.__plMutations += muts.length; });
      window.__plObserver.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    });
  } catch { /* ignore */ }
}
