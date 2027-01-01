import fs from 'node:fs';
import path from 'node:path';
import { ensureDir, formatMMSS, writeJson, writeText } from './util.js';
import { timestampToSeconds } from './judge.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function verdictClass(verdict) {
  if (verdict === 'pass') return 'pass';
  if (verdict === 'fail') return 'fail';
  return 'unverified';
}

function verdictEmoji(verdict) {
  if (verdict === 'pass') return '✓';
  if (verdict === 'fail') return '✕';
  return '?';
}

function tsButton(ts) {
  const sec = timestampToSeconds(ts);
  if (sec === null) return `<span class="ts-chip">${escapeHtml(ts)}</span>`;
  return `<button type="button" class="ts-chip ts-link" data-seek="${sec}" title="Jump to ${escapeHtml(ts)} in video">▶ ${escapeHtml(ts)}</button>`;
}

function formatBytes(n) {
  if (!Number.isFinite(n)) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Generate a self-contained static receipt page for one verification attempt.
 * Copies video + screenshots into receipt/assets so the receipt folder can be
 * shared or published as a standalone static site.
 */
export function generateReceipt({
  attemptDir, attemptNumber = 1, runId = '', evidence, verdict, claims, request, doneMessage, judgeMeta, fixInstruction = null,
}) {
  const receiptDir = ensureDir(path.join(attemptDir, 'receipt'));
  const assetsDir = ensureDir(path.join(receiptDir, 'assets'));
  const shotsDir = ensureDir(path.join(assetsDir, 'screenshots'));
  const dataDir = ensureDir(path.join(receiptDir, 'data'));

  const videoSrc = path.join(attemptDir, 'video.mp4');
  const videoCopied = fs.existsSync(videoSrc);
  if (videoCopied) fs.copyFileSync(videoSrc, path.join(assetsDir, 'video.mp4'));

  const allKeyframes = Array.isArray(evidence.keyframes) ? evidence.keyframes : [];
  const screenshots = [];
  let missingKeyframes = 0;
  for (const kf of allKeyframes) {
    const source = kf && kf.file ? path.join(attemptDir, kf.file) : null;
    if (source && fs.existsSync(source)) {
      fs.copyFileSync(source, path.join(shotsDir, path.basename(kf.file)));
      screenshots.push(kf);
    } else {
      missingKeyframes++;
    }
  }
  const verdictClaims = Array.isArray(verdict.claims) ? verdict.claims : [];
  const steps = Array.isArray(evidence.steps) ? evidence.steps : [];
  const consoleLines = Array.isArray(evidence.console) ? evidence.console : [];
  const pageErrors = Array.isArray(evidence.pageErrors) ? evidence.pageErrors : [];
  const networkEvents = Array.isArray(evidence.network) ? evidence.network : [];
  const deadClicks = Array.isArray(evidence.deadClicks) ? evidence.deadClicks : [];
  const checks = Array.isArray(evidence.checks) ? evidence.checks : [];

  // Copy data files for transparency.
  const copyIfExists = (name) => {
    const src = path.join(attemptDir, name);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dataDir, name));
  };
  for (const name of ['evidence.json', 'verdict.json', 'claims.json', 'fix-instruction.md', 'fix-instruction.json', 'server.log', 'judge-response.json']) {
    copyIfExists(name);
  }
  writeJson(path.join(dataDir, 'verdict.json'), verdict);
  writeJson(path.join(dataDir, 'metadata.json'), {
    runId,
    attemptNumber,
    generatedAt: new Date().toISOString(),
    scenario: evidence.scenario,
    judge: judgeMeta,
    mock: Boolean(verdict.mock || judgeMeta?.mock),
    judge_error: Boolean(verdict.judge_error || verdict.overall === 'error'),
    video: evidence.video,
    browser: evidence.browser,
    missingKeyframes,
    videoPresent: videoCopied,
  });

  const isMock = Boolean(verdict.mock || judgeMeta?.mock);
  const isError = Boolean(verdict.judge_error || verdict.overall === 'error');
  const overall = isError ? 'error' : (verdict.overall === 'pass' ? 'pass' : 'fail');
  const poster = screenshots[0] ? `assets/screenshots/${path.basename(screenshots[0].file)}` : '';
  const passCount = verdictClaims.filter((c) => c.verdict === 'pass').length;
  const failCount = verdictClaims.filter((c) => c.verdict === 'fail').length;
  const unverifiedCount = verdictClaims.filter((c) => c.verdict === 'unverified').length;
  const overallClass = overall;
  const recordedAt = evidence.startedAt ? new Date(evidence.startedAt).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC') : '';

  const keyframeCards = screenshots.map((kf) => {
    const sec = Math.floor((kf.tMs || 0) / 1000);
    const file = `assets/screenshots/${path.basename(kf.file)}`;
    return `
      <figure class="shot-card">
        <button type="button" class="shot-btn" data-seek="${sec}" title="Play from ${escapeHtml(formatMMSS(kf.tMs))}">
          <img src="${escapeHtml(file)}" alt="${escapeHtml(kf.label)} at ${escapeHtml(formatMMSS(kf.tMs))}" loading="lazy" />
        </button>
        <figcaption>
          <span class="ts-chip ts-link" data-seek="${sec}">▶ ${escapeHtml(formatMMSS(kf.tMs))}</span>
          <span>${escapeHtml(kf.id)} · ${escapeHtml(kf.label)}</span>
        </figcaption>
      </figure>`;
  }).join('\n');

  const stepRows = steps.map((s) => {
    const flags = [];
    if (s.result?.deadClick) flags.push('<span class="flag danger">DEAD CLICK</span>');
    if (s.result?.skipped) flags.push('<span class="flag warn">SKIPPED</span>');
    if (s.error) flags.push('<span class="flag danger">ERROR</span>');
    if (s.result?.matched === false) flags.push('<span class="flag warn">WAIT FAILED</span>');
    if (s.dom?.horizontalOverflow) flags.push('<span class="flag danger">H-OVERFLOW</span>');
    if (s.screenshot) flags.push(`<a class="shot-link" href="assets/screenshots/${escapeHtml(path.basename(s.screenshot))}" target="_blank" rel="noopener">screenshot</a>`);
    return `
      <tr>
        <td class="mono">${tsButton(formatMMSS(s.tMs))}</td>
        <td><strong>${escapeHtml(s.label)}</strong>${s.error ? `<div class="err-text">${escapeHtml(s.error.split('\n')[0])}</div>` : ''}${s.result?.skipped ? `<div class="muted small">${escapeHtml(s.result.reason || 'skipped')}</div>` : ''}</td>
        <td class="mono small">${escapeHtml((s.url || '').replace(/^https?:\/\/[^/]+/, ''))}</td>
        <td>${flags.join(' ') || '<span class="muted">—</span>'}</td>
      </tr>`;
  }).join('\n');

  const consoleRows = consoleLines.map((c) => `
      <tr class="${c.type === 'error' ? 'row-error' : ''}">
        <td class="mono">${tsButton(formatMMSS(c.tMs))}</td>
        <td class="mono">${escapeHtml(c.type)}</td>
        <td class="mono small wrap">${escapeHtml(c.text)}</td>
      </tr>`).join('\n');

  const pageErrorRows = pageErrors.map((e) => `
      <tr class="row-error">
        <td class="mono">${tsButton(formatMMSS(e.tMs))}</td>
        <td class="mono small wrap">${escapeHtml(e.message)}</td>
      </tr>`).join('\n');

  const networkRows = networkEvents.map((n) => {
    const statusCls = n.ok === false || (n.status && n.status >= 400) ? 'row-error' : '';
    const body = n.responseBody ? escapeHtml(n.responseBody) : (n.failure ? escapeHtml(n.failure) : '—');
    return `
      <tr class="${statusCls}">
        <td class="mono">${tsButton(formatMMSS(n.tMs))}</td>
        <td class="mono">${escapeHtml(n.method)}</td>
        <td class="mono small">${escapeHtml(n.path || n.url)}</td>
        <td class="mono">${n.status ?? '—'}</td>
        <td class="mono small wrap">${body}</td>
      </tr>`;
  }).join('\n');

  const checkItems = checks.map((c) => `
      <li><span class="badge ${c.passed ? 'pass' : 'fail'}">${c.passed ? '✓ PASS' : '✕ FAIL'}</span> <strong>${escapeHtml(c.name)}</strong> — ${escapeHtml(c.detail || '')} ${tsButton(formatMMSS(c.tMs))}</li>`).join('\n');

  const deadClickItems = deadClicks.map((d) => `
      <li><span class="flag danger">DEAD CLICK</span> <strong>${escapeHtml(d.label)}</strong> (${escapeHtml(d.selector)}) — ${escapeHtml(d.reason)} ${tsButton(formatMMSS(d.tMs))}</li>`).join('\n');

  const fixHtml = fixInstruction ? `
    <section class="panel fix-panel" id="fix-instruction">
      <h2>Fix instruction sent back to the coding agent</h2>
      <pre class="fix-pre">${escapeHtml(fixInstruction)}</pre>
    </section>` : '';

  const mockBanner = isMock ? `
    <div class="mock-banner" role="alert">
      <strong>MOCK JUDGE — NOT STEP 5.</strong> This receipt was produced with the offline mock judge for plumbing tests only. Its verdicts are deterministic placeholders, not model findings.
    </div>` : '';

  const errorBanner = isError ? `
    <div class="error-banner" role="alert">
      <strong>VERIFICATION ERROR — NO JUDGE VERDICT.</strong> ${escapeHtml(verdict.error_message || judgeMeta?.error?.message || verdict.summary || 'Verification could not complete.')} No claim was accepted; inspect the evidence and re-run after resolving the error.
    </div>` : '';

  const missingNote = (missingKeyframes > 0 || !videoCopied) ? `
    <section class="panel missing-panel">
      <h2>Missing recording artifacts</h2>
      <ul class="plain-list">
        ${!videoCopied ? '<li>video.mp4 was not produced (recording failed or did not finish).</li>' : ''}
        ${missingKeyframes > 0 ? `<li>${missingKeyframes} keyframe screenshot(s) were missing on disk and omitted.</li>` : ''}
      </ul>
    </section>` : '';

  const evidenceNotes = (verdict.evidence_notes || []).length
    ? `<section class="panel"><h2>Judge evidence notes</h2><ul class="plain-list">${verdict.evidence_notes.map((n) => `<li>${escapeHtml(n)}</li>`).join('')}</ul></section>`
    : '';

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>ProofLoop receipt — ${overall.toUpperCase()} — ${escapeHtml(evidence.scenario || 'run')}</title>
<style>
  :root {
    --bg: #f4f6fb; --card: #ffffff; --ink: #0f172a; --muted: #64748b; --line: #e2e8f0;
    --indigo: #4f46e5; --indigo-soft: #eef2ff; --pass: #047857; --pass-bg: #ecfdf5; --pass-line: #a7f3d0;
    --fail: #b91c1c; --fail-bg: #fef2f2; --fail-line: #fecaca; --warn: #92400e; --warn-bg: #fffbeb; --warn-line: #fde68a;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { font-family: "Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background: var(--bg); color: var(--ink); line-height: 1.5; -webkit-font-smoothing: antialiased; }
  a { color: var(--indigo); }
  .wrap { max-width: 1120px; margin: 0 auto; padding: 28px 16px 64px; }
  .topbar { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin-bottom: 22px; }
  .brand { display: flex; align-items: center; gap: 12px; }
  .logo { width: 40px; height: 40px; border-radius: 11px; background: linear-gradient(135deg, #6366f1, #4f46e5 55%, #7c3aed); color: #fff; display: grid; place-items: center; font-weight: 800; font-size: 20px; box-shadow: 0 8px 18px rgba(79,70,229,.3); }
  .brand-name { font-weight: 800; font-size: 20px; letter-spacing: -0.02em; }
  .tagline { color: var(--muted); font-size: 13px; margin-top: -2px; }
  .top-meta { font-size: 12.5px; color: var(--muted); text-align: right; }
  .mock-banner { background: #fef3c7; border: 1px solid #f59e0b; color: #78350f; padding: 13px 16px; border-radius: 12px; margin-bottom: 18px; font-size: 14px; }
  .error-banner { background: #fef2f2; border: 1px solid #dc2626; color: #7f1d1d; padding: 13px 16px; border-radius: 12px; margin-bottom: 18px; font-size: 14px; }
  .hero { background: var(--card); border: 1px solid var(--line); border-radius: 20px; padding: clamp(20px, 3vw, 32px); box-shadow: 0 18px 48px -28px rgba(15,23,42,.35); margin-bottom: 22px; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 24px; align-items: center; }
  .hero.fail { border-top: 6px solid #dc2626; }
  .hero.pass { border-top: 6px solid #059669; }
  .hero.error { border-top: 6px solid #d97706; }
  .missing-video { aspect-ratio: 16 / 9; display: grid; place-items: center; color: #cbd5e1; background: #0b1020; font-size: 14px; padding: 24px; text-align: center; }
  .missing-panel { border-color: #f59e0b; background: #fffbeb; }
  .hero h1 { margin: 0 0 8px; font-size: clamp(24px, 3.6vw, 34px); letter-spacing: -0.03em; line-height: 1.1; }
  .hero p { margin: 0; color: #475569; max-width: 68ch; font-size: 15.5px; }
  .verdict-stamp { display: inline-flex; align-items: center; gap: 10px; padding: 12px 20px; border-radius: 14px; font-weight: 800; font-size: 22px; letter-spacing: 0.02em; white-space: nowrap; }
  .verdict-stamp.pass { background: var(--pass-bg); color: var(--pass); border: 1.5px solid var(--pass-line); }
  .verdict-stamp.fail { background: var(--fail-bg); color: var(--fail); border: 1.5px solid var(--fail-line); }
  .verdict-stamp.error { background: var(--warn-bg); color: var(--warn); border: 1.5px solid var(--warn-line); }
  .hero-stats { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 16px; }
  .stat { background: #f8fafc; border: 1px solid var(--line); border-radius: 10px; padding: 8px 12px; font-size: 12.5px; color: #475569; }
  .stat strong { color: var(--ink); font-weight: 700; }
  .lied { color: var(--fail); font-weight: 700; }
  .panel { background: var(--card); border: 1px solid var(--line); border-radius: 18px; padding: clamp(18px, 2.6vw, 26px); margin-bottom: 22px; box-shadow: 0 10px 30px -24px rgba(15,23,42,.3); }
  .panel h2 { margin: 0 0 14px; font-size: 18px; letter-spacing: -0.02em; }
  .panel h2 .count { color: var(--muted); font-weight: 600; font-size: 13px; margin-left: 6px; }
  .video-shell { position: relative; border-radius: 14px; overflow: hidden; background: #0b1020; border: 1px solid #1e293b; }
  video { display: block; width: 100%; height: auto; max-height: 78vh; background: #0b1020; }
  .video-caption { display: flex; flex-wrap: wrap; gap: 10px 18px; justify-content: space-between; margin-top: 10px; font-size: 12.5px; color: var(--muted); }
  .claim-card { border: 1px solid var(--line); border-radius: 14px; padding: 16px 18px; margin-bottom: 12px; background: #fff; border-left-width: 5px; }
  .claim-card.pass { border-left-color: #10b981; }
  .claim-card.fail { border-left-color: #ef4444; background: #fffafa; }
  .claim-card.unverified { border-left-color: #f59e0b; background: #fffdf7; }
  .claim-head { display: flex; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
  .claim-id { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-weight: 700; background: #f1f5f9; border-radius: 7px; padding: 3px 8px; font-size: 12.5px; color: #334155; flex: none; }
  .claim-title { font-weight: 700; font-size: 15.5px; flex: 1 1 300px; min-width: 0; }
  .badge { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; font-weight: 800; letter-spacing: 0.04em; padding: 5px 10px; border-radius: 999px; white-space: nowrap; }
  .badge.pass { background: var(--pass-bg); color: var(--pass); border: 1px solid var(--pass-line); }
  .badge.fail { background: var(--fail-bg); color: var(--fail); border: 1px solid var(--fail-line); }
  .badge.unverified { background: var(--warn-bg); color: var(--warn); border: 1px solid var(--warn-line); }
  .claim-meta { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 10px 0 12px; font-size: 12.5px; color: var(--muted); }
  .confidence { background: #f8fafc; border: 1px solid var(--line); border-radius: 999px; padding: 2px 9px; }
  .ts-row { display: inline-flex; gap: 6px; flex-wrap: wrap; }
  .ts-chip { display: inline-flex; align-items: center; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; font-weight: 700; padding: 3px 8px; border-radius: 7px; background: var(--indigo-soft); color: #3730a3; border: 1px solid #e0e7ff; text-decoration: none; white-space: nowrap; }
  .ts-link { cursor: pointer; }
  .ts-link:hover { background: #e0e7ff; }
  .claim-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px; }
  .claim-grid p { margin: 4px 0 0; font-size: 13.5px; color: #334155; }
  .label { display: block; font-size: 11px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: #64748b; }
  .fix-box { margin-top: 12px; padding: 12px 14px; border-radius: 10px; background: #fff7ed; border: 1px solid #fed7aa; }
  .fix-box p { margin: 4px 0 0; font-size: 13.5px; color: #7c2d12; }
  .fix-pre { margin: 0; white-space: pre-wrap; word-break: break-word; background: #0f172a; color: #e2e8f0; padding: 16px; border-radius: 12px; font: 12.5px/1.55 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; overflow-x: auto; }
  .shot-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 14px; }
  .shot-card { margin: 0; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; background: #fff; }
  .shot-btn { display: block; width: 100%; padding: 0; border: 0; background: #0b1020; cursor: pointer; }
  .shot-btn img { display: block; width: 100%; height: auto; aspect-ratio: 16 / 9; object-fit: cover; }
  .shot-card figcaption { padding: 9px 11px; font-size: 12px; color: #475569; display: flex; flex-direction: column; gap: 6px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th { text-align: left; font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase; color: #64748b; padding: 8px 10px; border-bottom: 1px solid var(--line); }
  td { padding: 9px 10px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
  tr:last-child td { border-bottom: 0; }
  .row-error td { background: #fff7f7; }
  .table-scroll { overflow-x: auto; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  .small { font-size: 12px; }
  .wrap { overflow-wrap: anywhere; }
  .muted { color: var(--muted); }
  .flag { display: inline-block; font-size: 10.5px; font-weight: 800; padding: 2px 7px; border-radius: 5px; letter-spacing: 0.04em; }
  .flag.danger { background: var(--fail-bg); color: var(--fail); border: 1px solid var(--fail-line); }
  .flag.warn { background: var(--warn-bg); color: var(--warn); border: 1px solid var(--warn-line); }
  .err-text { color: var(--fail); font-size: 12px; margin-top: 3px; }
  .shot-link { font-size: 12px; font-weight: 700; }
  .plain-list { margin: 0; padding-left: 20px; color: #334155; font-size: 14px; }
  .plain-list li { margin-bottom: 6px; }
  details summary { cursor: pointer; font-weight: 700; color: #334155; padding: 4px 0; }
  details[open] summary { margin-bottom: 10px; }
  .empty-note { color: var(--muted); font-size: 13.5px; margin: 0; }
  footer { text-align: center; color: var(--muted); font-size: 12px; margin-top: 28px; }
  @media (max-width: 720px) {
    .hero { grid-template-columns: minmax(0, 1fr); }
    .verdict-stamp { font-size: 18px; padding: 10px 14px; }
    .top-meta { text-align: left; }
  }
</style>
</head>
<body>
<div class="wrap">
  <header class="topbar">
    <div class="brand">
      <div class="logo">P</div>
      <div>
        <div class="brand-name">ProofLoop</div>
        <div class="tagline">Done is a claim, video is proof.</div>
      </div>
    </div>
    <div class="top-meta">
      Receipt generated ${escapeHtml(new Date().toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC'))}<br />
      Run ${escapeHtml(runId || '—')} · Attempt ${escapeHtml(attemptNumber)}
    </div>
  </header>

  ${mockBanner}
  ${errorBanner}

  <section class="hero ${overallClass}">
    <div>
      <h1>${overall === 'pass' ? 'Every claim verified on video.' : overall === 'error' ? 'Verification could not complete.' : 'The agent claimed done. The video says otherwise.'}</h1>
      <p>${escapeHtml(verdict.summary || '')}</p>
      <div class="hero-stats">
        <span class="stat"><strong>${passCount}/${verdictClaims.length}</strong> claims passed</span>
        <span class="stat"><strong>${failCount}</strong> failed</span>
        <span class="stat"><strong>${unverifiedCount}</strong> unverified</span>
        <span class="stat">Judge <strong>${escapeHtml(judgeMeta?.model || 'unknown')}</strong>${isMock ? ' (MOCK)' : ''}</span>
        <span class="stat">Video <strong>${escapeHtml(formatMMSS(evidence.video?.durationMs || evidence.durationMs || 0))}</strong> · ${escapeHtml(evidence.video?.mode || 'video')}</span>
        <span class="stat">Scenario <strong>${escapeHtml(evidence.scenario || '')}</strong></span>
        ${verdict.agent_claim_contradicted ? '<span class="stat lied">Agent claim contradicted by evidence</span>' : ''}
      </div>
    </div>
    <div class="verdict-stamp ${overallClass}">${overall === 'pass' ? '✓ PASS' : overall === 'error' ? '! ERROR' : '✕ FAIL'}</div>
  </section>

  <section class="panel">
    <h2>Recorded walkthrough video <span class="count">click any timestamp to jump</span></h2>
    <div class="video-shell">
      ${videoCopied ? `<video id="proof-video" controls preload="metadata" ${poster ? `poster="${escapeHtml(poster)}"` : ''}>
        <source src="assets/video.mp4" type="video/mp4" />
        Your browser does not support HTML5 video. <a href="assets/video.mp4">Download video.mp4</a>.
      </video>` : '<div class="missing-video">No video was recorded for this attempt. See the error banner and raw evidence below.</div>'}
    </div>
    <div class="video-caption">
      <span>Browser: Chromium ${escapeHtml(evidence.browser?.version || '')}${evidence.browser?.localBridge ? ' (sandboxed, loopback bridge)' : ''} · ${escapeHtml(evidence.video?.width || 1280)}×${escapeHtml(evidence.video?.height || 720)} · ${escapeHtml(evidence.video?.fps || 10)} fps · ${escapeHtml(formatBytes(evidence.video?.size))}</span>
      <span>Recorded ${escapeHtml(recordedAt)} · ${steps.length} steps · ${consoleLines.length} console lines · ${networkEvents.length} network events</span>
    </div>
  </section>

  <section class="panel">
    <h2>Claim checklist <span class="count">${passCount} pass · ${failCount} fail · ${unverifiedCount} unverified</span></h2>
    ${verdictClaims.length ? verdictClaims.map((c) => {
      const cls = verdictClass(c.verdict);
      const ts = (c.timestamps || []).map(tsButton).join(' ');
      return `
      <article class="claim-card ${cls}" id="claim-${escapeHtml(c.id)}">
        <div class="claim-head">
          <div class="claim-id">${escapeHtml(c.id)}</div>
          <div class="claim-title">${escapeHtml(c.claim)}</div>
          <div class="badge ${cls}">${verdictEmoji(c.verdict)} ${escapeHtml(c.verdict.toUpperCase())}</div>
        </div>
        <div class="claim-meta">
          <span class="confidence">confidence ${Math.round((c.confidence ?? 0) * 100)}%</span>
          <span class="ts-row">${ts || '<span class="muted">no timestamp</span>'}</span>
        </div>
        <div class="claim-grid">
          <div><span class="label">Observed in video / evidence</span><p>${escapeHtml(c.observed)}</p></div>
          <div><span class="label">Judge reasoning</span><p>${escapeHtml(c.reason)}</p></div>
        </div>
        ${c.fix_instruction ? `<div class="fix-box"><span class="label">Fix instruction</span><p>${escapeHtml(c.fix_instruction)}</p></div>` : ''}
      </article>`;
    }).join('\n') : '<p class="empty-note">No claims extracted.</p>'}
  </section>

  ${evidenceNotes}

  <section class="panel">
    <h2>Keyframes <span class="count">${screenshots.length} screenshots from the recording</span></h2>
    ${keyframeCards ? `<div class="shot-grid">${keyframeCards}</div>` : '<p class="empty-note">No screenshots captured.</p>'}
  </section>

  ${fixHtml}

  ${missingNote}

  <section class="panel">
    <h2>Deterministic checks &amp; dead clicks</h2>
    ${checkItems || deadClickItems ? `<ul class="plain-list">${checkItems}${deadClickItems}</ul>` : '<p class="empty-note">No deterministic check assertions or dead clicks were recorded in this run.</p>'}
  </section>

  <section class="panel">
    <h2>Evidence timeline <span class="count">${steps.length} steps</span></h2>
    <div class="table-scroll">
      <table>
        <thead><tr><th>Time</th><th>Step</th><th>URL</th><th>Flags</th></tr></thead>
        <tbody>${stepRows || '<tr><td colspan="4" class="muted">No steps recorded.</td></tr>'}</tbody>
      </table>
    </div>
  </section>

  <section class="panel">
    <h2>Console &amp; page errors <span class="count">${consoleLines.length + pageErrors.length} entries</span></h2>
    ${consoleRows || pageErrorRows ? `
    <div class="table-scroll">
      <table>
        <thead><tr><th>Time</th><th>Type</th><th>Message</th></tr></thead>
        <tbody>${consoleRows}${pageErrorRows}</tbody>
      </table>
    </div>` : '<p class="empty-note">No console messages or page errors were recorded.</p>'}
  </section>

  <section class="panel">
    <h2>Network evidence <span class="count">${networkEvents.length} requests</span></h2>
    ${networkRows ? `
    <div class="table-scroll">
      <table>
        <thead><tr><th>Time</th><th>Method</th><th>Path</th><th>Status</th><th>Response / failure</th></tr></thead>
        <tbody>${networkRows}</tbody>
      </table>
    </div>` : '<p class="empty-note">No network events captured.</p>'}
  </section>

  <section class="panel">
    <h2>Raw artifacts</h2>
    <ul class="plain-list">
      ${videoCopied ? `<li><a href="assets/video.mp4">video.mp4</a> — full recorded walkthrough (${escapeHtml(formatMMSS(evidence.video?.durationMs || 0))})</li>` : '<li class="muted">video.mp4 — not produced</li>'}
      ${screenshots.map((kf) => `<li><a href="assets/screenshots/${escapeHtml(path.basename(kf.file))}">${escapeHtml(path.basename(kf.file))}</a> — ${escapeHtml(formatMMSS(kf.tMs))} · ${escapeHtml(kf.label)}</li>`).join('')}
      ${fs.existsSync(path.join(dataDir, 'evidence.json')) ? '<li><a href="data/evidence.json">evidence.json</a></li>' : ''}
      ${fs.existsSync(path.join(dataDir, 'verdict.json')) ? '<li><a href="data/verdict.json">verdict.json</a></li>' : ''}
      ${fs.existsSync(path.join(dataDir, 'claims.json')) ? '<li><a href="data/claims.json">claims.json</a></li>' : ''}
      ${fs.existsSync(path.join(dataDir, 'fix-instruction.md')) ? '<li><a href="data/fix-instruction.md">fix-instruction.md</a></li>' : ''}
      ${fs.existsSync(path.join(dataDir, 'server.log')) ? '<li><a href="data/server.log">server.log</a></li>' : ''}
    </ul>
  </section>

  <footer>
    ProofLoop · Step Code plugin · ${isMock ? 'MOCK JUDGE (offline plumbing test)' : isError ? 'verification error — no judge verdict' : `judged by ${escapeHtml(judgeMeta?.model || 'Step 5')}`} · every claim backed by the video and evidence above.
  </footer>
</div>
<script>
  const video = document.getElementById('proof-video');
  function seek(seconds) {
    if (!video) return;
    const target = Math.max(0, Number(seconds) || 0);
    try { video.currentTime = Math.max(0, target - 0.15); } catch (e) {}
    video.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const p = video.play();
    if (p && p.catch) p.catch(function () {});
  }
  document.querySelectorAll('[data-seek]').forEach(function (el) {
    el.addEventListener('click', function (event) {
      if (el.classList.contains('ts-chip') && !el.classList.contains('ts-link')) return;
      event.preventDefault();
      seek(Number(el.getAttribute('data-seek')));
    });
  });
</script>
</body>
</html>
`;

  const htmlFile = path.join(receiptDir, 'index.html');
  writeText(htmlFile, html);
  return { receiptDir, htmlFile };
}
