import fs from 'node:fs';
import path from 'node:path';
import { chatCompletion, StepFunError } from './stepfun.js';
import { CLAIMS_SYSTEM_PROMPT, buildClaimsUserMessage, extractJson, normalizeClaims, mockExtractClaims } from './claims.js';
import { formatMMSS, truncate } from './util.js';

export const JUDGE_SYSTEM_PROMPT = `You are ProofLoop's independent verification judge. A coding agent claims a web app task is done. You receive (1) the original user request, (2) the extracted claim checklist, (3) a screen recording of an adversarial browser walkthrough (the video is the primary evidence), and (4) machine-collected evidence: timestamped actions, DOM snapshots, console messages, page errors, network requests, dead-click detection, and labeled keyframe screenshots.

Judge each claim independently and strictly from what the video and evidence show.

Rules:
1. PASS requires direct demonstration in the recording/evidence: the claimed behavior visibly happened AND no contradicting console error or failed network request occurred for that behavior. Expected validation responses (for example a 400/401 on invalid credentials or a DOM mutation showing required-field errors) are supporting evidence, not contradictions. Match exact strings, routes, and credentials when the claim specifies them.
2. FAIL when observed behavior contradicts the claim, or when the claim asserts a user-visible outcome (for example "valid credentials reach the dashboard") that never happens even though the walkthrough exercised the flow. A claimed success with an error toast, unhandled exception, wrong page, or missing persistence is FAIL.
3. UNVERIFIED only when the walkthrough never exercised the claim at all. Overall pass requires every claim to be PASS; any fail or unverified means overall is "fail".
4. Cite timestamps in the video timeline as "MM:SS" (example "00:07"). Evidence step tMs and keyframe timestamps map to the video timeline; use them. For each claim give at least one timestamp when exercised.
5. Never trust the agent's done message as evidence. Never assume code works because the agent says so.
6. Set "agent_claim_contradicted" to true when at least one FAIL directly contradicts an explicit claim in the done message.
7. For every FAIL or UNVERIFIED claim provide a concrete fix_instruction a coding agent can act on: state what is broken, point to the observed evidence (URL, network status, console error, UI text), and state the exact observable behavior required after the fix. For PASS claims fix_instruction must be null.
8. Keep "summary" to 2-4 sentences aimed at the user who asked for the work.

Return STRICT JSON only, with no markdown fences, matching this exact shape:
{
  "overall": "pass" | "fail",
  "agent_claim_contradicted": true | false,
  "summary": "...",
  "claims": [
    {
      "id": "C1",
      "claim": "...",
      "verdict": "pass" | "fail" | "unverified",
      "confidence": 0.0-1.0,
      "timestamps": ["00:07"],
      "observed": "what the video/evidence actually shows",
      "reason": "why this verdict follows",
      "fix_instruction": "..." | null
    }
  ],
  "evidence_notes": ["..."]
}`;

export function compactEvidence(evidence) {
  return {
    schema: evidence.schema,
    runId: evidence.runId,
    scenario: evidence.scenario,
    appUrl: evidence.appUrl,
    startedAt: evidence.startedAt,
    durationMs: evidence.durationMs,
    video: evidence.video,
    browser: evidence.browser,
    steps: (evidence.steps || []).map((s) => ({
      index: s.index,
      id: s.id,
      label: s.label,
      action: s.action,
      t: formatMMSS(s.tMs),
      tMs: s.tMs,
      url: s.url,
      title: s.title,
      viewport: s.viewport,
      screenshot: s.screenshot || null,
      note: s.note || null,
      result: s.result || null,
      dom: s.dom ? {
        visibleText: truncate(s.dom.visibleText, 700),
        horizontalOverflow: s.dom.horizontalOverflow,
        scrollWidth: s.dom.scrollWidth,
        clientWidth: s.dom.clientWidth,
      } : null,
    })),
    console: (evidence.console || []).slice(0, 80).map((m) => ({
      t: formatMMSS(m.tMs), tMs: m.tMs, type: m.type, text: truncate(m.text, 600),
    })),
    pageErrors: (evidence.pageErrors || []).slice(0, 40).map((e) => ({
      t: formatMMSS(e.tMs), tMs: e.tMs, message: truncate(e.message, 800),
    })),
    network: (evidence.network || []).slice(0, 100).map((n) => ({
      t: formatMMSS(n.tMs), tMs: n.tMs, method: n.method, url: n.url, path: n.path,
      resourceType: n.resourceType, status: n.status, ok: n.ok,
      failure: n.failure || null, durationMs: n.durationMs,
      requestBody: n.requestBody ? truncate(n.requestBody, 400) : null,
      responseBody: n.responseBody ? truncate(n.responseBody, 700) : null,
    })),
    deadClicks: evidence.deadClicks || [],
    checks: evidence.checks || [],
    keyframes: (evidence.keyframes || []).map((k) => ({
      id: k.id, stepId: k.stepId, label: k.label, t: formatMMSS(k.tMs), tMs: k.tMs, file: k.file,
    })),
  };
}

export function buildJudgeText({ request, doneMessage, claims, evidence }) {
  const compact = compactEvidence(evidence);
  const keyframeList = (compact.keyframes || [])
    .map((k) => `${k.id} at ${k.t} (step "${k.label}", tMs=${k.tMs})`)
    .join('; ');
  return [
    '# ORIGINAL USER REQUEST',
    truncate(request, 8000),
    '',
    '# AGENT "DONE" MESSAGE (claims to verify, not evidence)',
    truncate(doneMessage, 8000),
    '',
    '# CLAIM CHECKLIST (return exactly one verdict per id, in order)',
    JSON.stringify({ claims }, null, 2),
    '',
    '# MACHINE-COLLECTED EVIDENCE (timestamps are relative to video start; t = MM:SS)',
    JSON.stringify(compact, null, 2),
    '',
    '# KEYFRAMES',
    keyframeList
      ? `Labeled keyframe screenshots follow the evidence text in order: ${keyframeList}. Each is a still from the same video at the stated timestamp.`
      : 'No keyframe screenshots were captured; rely on the video and evidence above.',
    '',
    'Verify every claim above and return the strict JSON verdict object now.',
  ].join('\n');
}

function readBase64(file) {
  return fs.readFileSync(file).toString('base64');
}

export function buildJudgeMessages({ request, doneMessage, claims, evidence, keyframes = [], videoFile }) {
  const videoB64 = readBase64(videoFile);
  const content = [
    { type: 'video_url', video_url: { url: `data:video/mp4;base64,${videoB64}` } },
    { type: 'text', text: buildJudgeText({ request, doneMessage, claims, evidence }) },
  ];
  (keyframes || []).forEach((kf, idx) => {
    if (!fs.existsSync(kf.file)) return;
    content.push({
      type: 'text',
      text: `Keyframe ${kf.id || `K${idx + 1}`} — ${formatMMSS(kf.tMs)} — step "${kf.label || ''}" (${kf.file ? path.basename(kf.file) : ''})`,
    });
    content.push({
      type: 'image_url',
      image_url: { url: `data:image/jpeg;base64,${readBase64(kf.file)}`, detail: 'high' },
    });
  });
  return [
    { role: 'system', content: JUDGE_SYSTEM_PROMPT },
    { role: 'user', content },
  ];
}

export function normalizeTimestampValue(value) {
  const out = [];
  const push = (v) => {
    if (v === null || v === undefined) return;
    if (typeof v === 'number' && Number.isFinite(v)) {
      if (v < 0) return;
      const sec = v > 600 ? Math.floor(v / 1000) : Math.floor(v);
      out.push(formatMMSS(sec * 1000));
      return;
    }
    const s = String(v).trim();
    if (!s) return;
    // Models sometimes return several timestamps in one string ("00:05, 00:07").
    if (/[,;]|\band\b/i.test(s)) {
      const parts = s.split(/\s*(?:[,;]|\band\b)\s*/i).filter(Boolean);
      if (parts.length > 1) {
        parts.forEach(push);
        return;
      }
    }
    let m = s.match(/(\d{1,3}):(\d{1,2})(?:\.\d+)?/);
    if (m) {
      const mins = parseInt(m[1], 10);
      const secs = parseInt(m[2], 10);
      out.push(formatMMSS((mins * 60 + secs) * 1000));
      return;
    }
    m = s.match(/^(\d+(?:\.\d+)?)\s*(?:ms|milliseconds?)$/i);
    if (m) { out.push(formatMMSS(parseFloat(m[1]))); return; }
    m = s.match(/^(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds?)?$/i);
    if (m) { out.push(formatMMSS(parseFloat(m[1]) * 1000)); return; }
    out.push(s);
  };
  if (Array.isArray(value)) value.forEach(push);
  else push(value);
  return [...new Set(out)].slice(0, 6);
}

export function timestampToSeconds(ts) {
  const m = String(ts || '').match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

function normalizeVerdictWord(word) {
  const v = String(word ?? '').toLowerCase().trim();
  if (['pass', 'passed', 'true', 'yes', 'proven', 'verified', 'ok'].includes(v)) return 'pass';
  if (['fail', 'failed', 'false', 'no', 'contradicted', 'lie', 'broken', 'error'].includes(v)) return 'fail';
  return 'unverified';
}

/**
 * Normalize and validate a judge response against the extracted claims.
 * Lenient on formatting (so one malformed field does not force a costly video retry),
 * strict on the contract: every claim gets exactly one verdict and overall is consistent.
 */
export function normalizeVerdict(parsed, claims) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Judge response is not a JSON object');
  }
  const rawClaimList = Array.isArray(parsed.claims)
    ? parsed.claims
    : (parsed.claims && typeof parsed.claims === 'object' ? Object.values(parsed.claims) : []);
  const rawClaims = rawClaimList.filter((c) => c && typeof c === 'object');
  const byId = new Map();
  for (const c of rawClaims) {
    const id = String(c.id ?? '').trim().toUpperCase();
    if (id) byId.set(id, c);
  }
  const notes = [];
  const outClaims = claims.map((claim, idx) => {
    let c = byId.get(claim.id.toUpperCase());
    if (!c && rawClaims[idx] && (!rawClaims[idx].id || !byId.has(String(rawClaims[idx].id).toUpperCase()))) {
      c = rawClaims[idx];
    }
    if (!c) {
      notes.push(`Judge omitted ${claim.id}; recorded as unverified.`);
      c = {};
    }
    const verdict = normalizeVerdictWord(c.verdict ?? c.status ?? c.result);
    let confidence = Number(c.confidence);
    if (!Number.isFinite(confidence)) confidence = verdict === 'pass' ? 0.75 : verdict === 'fail' ? 0.75 : 0.3;
    confidence = Math.max(0, Math.min(1, confidence));
    const timestamps = normalizeTimestampValue(c.timestamps ?? c.timestamp ?? c.t);
    let observed = String(c.observed ?? c.evidence ?? '').trim();
    let reason = String(c.reason ?? c.explanation ?? '').trim();
    if (!observed) observed = verdict === 'unverified' ? 'No matching behavior was exercised in the walkthrough.' : 'Not stated by judge; see evidence.';
    if (!reason) reason = verdict === 'pass' ? 'Demonstrated in video/evidence.' : verdict === 'fail' ? 'Contradicted by video/evidence.' : 'Not exercised in the walkthrough.';
    let fixInstruction = c.fix_instruction ?? c.fixInstruction ?? c.fix ?? null;
    if (fixInstruction !== null && typeof fixInstruction !== 'string') fixInstruction = JSON.stringify(fixInstruction);
    if (verdict === 'pass') fixInstruction = null;
    else if (!fixInstruction || !fixInstruction.trim()) {
      fixInstruction = `Make this claim true and observable: ${claim.text}`;
    }
    return {
      id: claim.id,
      claim: claim.text,
      category: claim.category || null,
      verdict,
      confidence: Number(confidence.toFixed(2)),
      timestamps,
      observed,
      reason,
      fix_instruction: fixInstruction ? String(fixInstruction).trim() : null,
    };
  });
  const allPass = outClaims.length > 0 && outClaims.every((c) => c.verdict === 'pass');
  const computedOverall = allPass ? 'pass' : 'fail';
  const modelOverallRaw = String(parsed.overall ?? parsed.verdict ?? '').toLowerCase().trim();
  const modelOverall = ['pass', 'passed'].includes(modelOverallRaw) ? 'pass' : modelOverallRaw ? 'fail' : null;
  if (modelOverall && modelOverall !== computedOverall) {
    notes.push(`Model overall="${modelOverallRaw}" was normalized to "${computedOverall}" to match per-claim verdicts.`);
  }
  const anyFail = outClaims.some((c) => c.verdict === 'fail');
  const boolValue = (value) => {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      const v = value.trim().toLowerCase();
      if (['true', 'yes', '1'].includes(v)) return true;
      if (['false', 'no', '0', ''].includes(v)) return false;
    }
    return null;
  };
  const explicitContradicted = boolValue(parsed.agent_claim_contradicted);
  const fallbackContradicted = boolValue(parsed.contradicted);
  const contradicted = explicitContradicted !== null
    ? explicitContradicted
    : (fallbackContradicted !== null ? fallbackContradicted : anyFail);
  const summary = String(parsed.summary || '').trim() || (allPass
    ? 'All extracted claims passed verification.'
    : `${outClaims.filter((c) => c.verdict !== 'pass').length} of ${outClaims.length} claims failed verification.`);
  const evidenceNotes = Array.isArray(parsed.evidence_notes)
    ? parsed.evidence_notes.map((n) => String(n)).filter(Boolean).slice(0, 12)
    : (typeof parsed.evidence_notes === 'string' ? [parsed.evidence_notes] : []);
  return {
    overall: computedOverall,
    agent_claim_contradicted: contradicted || anyFail,
    summary,
    claims: outClaims,
    evidence_notes: evidenceNotes,
    normalization_notes: notes,
  };
}

export function mockJudge({ claims, outcome = 'pass', failIds = null }) {
  const mode = String(outcome || 'pass').toLowerCase();
  const failing = new Set(
    Array.isArray(failIds) && failIds.length
      ? failIds.map((x) => String(x).toUpperCase())
      : (mode === 'fail' ? [claims[0].id.toUpperCase()] : []),
  );
  const verdictClaims = claims.map((claim, idx) => {
    let verdict = mode === 'pass' ? 'pass' : mode === 'unverified' ? 'unverified' : (failing.has(claim.id.toUpperCase()) ? 'fail' : 'pass');
    if (mode === 'fail' && failing.size === 0 && idx === 0) verdict = 'fail';
    return {
      id: claim.id,
      claim: claim.text,
      category: claim.category,
      verdict,
      confidence: 0.5,
      timestamps: ['00:00'],
      observed: 'MOCK judge: deterministic offline verdict, not a model observation.',
      reason: `MOCK judge outcome=${mode}. This is NOT a Step 5 verdict.`,
      fix_instruction: verdict === 'pass' ? null : `MOCK fix instruction for ${claim.id}: make "${claim.text}" visibly true, then re-run.`,
    };
  });
  return normalizeVerdict({
    overall: verdictClaims.every((c) => c.verdict === 'pass') ? 'pass' : 'fail',
    agent_claim_contradicted: verdictClaims.some((c) => c.verdict === 'fail'),
    summary: `MOCK judge (${mode}): offline plumbing verdict. Not a Step 5 result.`,
    claims: verdictClaims,
    evidence_notes: ['MOCK judge enabled: no Step 5 API call was made for this attempt.'],
  }, claims);
}

function envPositiveInt(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

function envTimeoutMs(name, fallback) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/**
 * Extract claims using Step 5 or the offline mock.
 */
export async function extractClaims({
  judgeMode, stepCfg, request, doneMessage, mockClaims, mockUsage, onUsage,
}) {
  if (judgeMode === 'mock') {
    const claims = mockExtractClaims({ doneMessage, mockClaims });
    return {
      claims,
      meta: { mode: 'mock', model: 'mock', mock: true, latencyMs: 0, usage: null, note: 'Offline mock extraction: not Step 5.' },
      raw: { claims },
    };
  }
  const started = Date.now();
  const timeoutMs = envTimeoutMs('PROOFLOOP_CLAIMS_TIMEOUT_MS', 300000);
  const maxRetries = envPositiveInt('PROOFLOOP_CLAIMS_RETRIES', 2);
  const body = {
    model: stepCfg.model,
    messages: [
      { role: 'system', content: CLAIMS_SYSTEM_PROMPT },
      { role: 'user', content: buildClaimsUserMessage({ request, doneMessage }) },
    ],
    response_format: { type: 'json_object' },
    temperature: 0.1,
    max_tokens: 4096,
    reasoning_effort: process.env.PROOFLOOP_CLAIMS_EFFORT || 'low',
  };
  const metaFor = (result, repairAttempts, callStarted) => ({
    mode: 'step-5',
    model: result.model,
    mock: false,
    latencyMs: Date.now() - callStarted,
    apiLatencyMs: result.latencyMs,
    usage: result.usage || null,
    responseId: result.id || null,
    reasoningEffort: body.reasoning_effort,
    repairAttempts,
  });
  let result = await chatCompletion(stepCfg, body, { timeoutMs, maxRetries });
  let meta = metaFor(result, 0, started);
  if (onUsage) onUsage('claims', meta, body, result.content, result.reasoning);
  let parsed;
  let parseError = null;
  try {
    parsed = extractJson(result.content);
  } catch (err) {
    parseError = err;
  }
  if (parseError) {
    // One repair attempt without resending any video (claims extraction is text only).
    const repairBody = {
      ...body,
      messages: [
        ...body.messages,
        { role: 'assistant', content: result.content },
        { role: 'user', content: 'Your previous reply was not valid JSON. Return ONLY the strict JSON object {"claims":[...]} with no prose or code fences.' },
      ],
    };
    const repair = await chatCompletion(stepCfg, repairBody, { timeoutMs, maxRetries });
    meta = metaFor(repair, 1, started);
    if (onUsage) onUsage('claims-repair', meta, repairBody, repair.content, repair.reasoning);
    parsed = extractJson(repair.content);
    result = repair;
  }
  const claims = normalizeClaims(parsed);
  meta.usage = result.usage || null;
  meta.responseId = result.id || null;
  meta.model = result.model;
  meta.latencyMs = Date.now() - started;
  return { claims, meta, raw: { parsed, content: result.content, reasoningChars: (result.reasoning || '').length } };
}

/**
 * Judge a recorded attempt using Step 5 native video or the offline mock.
 */
export async function judgeEvidence({
  judgeMode, stepCfg, request, doneMessage, claims, evidence, keyframes, videoFile,
  mockOutcome, mockFailIds, mockUsage, onUsage,
}) {
  if (judgeMode === 'mock') {
    const verdict = mockJudge({ claims, outcome: mockOutcome, failIds: mockFailIds });
    verdict.mock = true;
    return {
      verdict,
      meta: { mode: 'mock', model: 'mock', mock: true, latencyMs: 0, usage: null, note: 'Offline mock judge: not Step 5.' },
      raw: verdict,
    };
  }
  const started = Date.now();
  const timeoutMs = envTimeoutMs('PROOFLOOP_JUDGE_TIMEOUT_MS', 420000);
  const maxRetries = envPositiveInt('PROOFLOOP_JUDGE_RETRIES', 2);
  const messages = buildJudgeMessages({ request, doneMessage, claims, evidence, keyframes, videoFile });
  const body = {
    model: stepCfg.model,
    messages,
    response_format: { type: 'json_object' },
    temperature: 0.1,
    max_tokens: 16384,
    reasoning_effort: process.env.PROOFLOOP_JUDGE_EFFORT || 'medium',
  };
  const metaFor = (result, repairAttempts) => ({
    mode: 'step-5',
    model: result.model,
    mock: false,
    latencyMs: Date.now() - started,
    apiLatencyMs: result.latencyMs,
    usage: result.usage || null,
    responseId: result.id || null,
    reasoningEffort: body.reasoning_effort,
    finishReason: result.finishReason,
    repairAttempts,
  });
  let result = await chatCompletion(stepCfg, body, { timeoutMs, maxRetries });
  let meta = metaFor(result, 0);
  if (onUsage) onUsage('judge', meta, body, result.content, result.reasoning);
  let parsed;
  try {
    parsed = extractJson(result.content);
  } catch (err) {
    // One repair retry; this re-sends the video, so only on unparseable output.
    const repairBody = {
      ...body,
      messages: [
        ...messages,
        { role: 'assistant', content: result.content },
        { role: 'user', content: 'Return ONLY the strict JSON verdict object described in the system prompt. No prose, no markdown fences.' },
      ],
    };
    const repair = await chatCompletion(stepCfg, repairBody, { timeoutMs, maxRetries });
    meta = metaFor(repair, 1);
    if (onUsage) onUsage('judge-repair', meta, repairBody, repair.content, repair.reasoning);
    parsed = extractJson(repair.content);
    result = repair;
  }
  const verdict = normalizeVerdict(parsed, claims);
  meta.usage = result.usage || null;
  meta.responseId = result.id || null;
  meta.model = result.model;
  meta.finishReason = result.finishReason;
  meta.latencyMs = Date.now() - started;
  return { verdict, meta, raw: { parsed, content: result.content, reasoningChars: (result.reasoning || '').length } };
}

export function buildFixInstruction({ runId, attemptNumber, request, doneMessage, claims, verdict, maxLoops = 3 }) {
  const failures = verdict.claims.filter((c) => c.verdict !== 'pass');
  const passes = verdict.claims.filter((c) => c.verdict === 'pass');
  const lines = [];
  lines.push('# ProofLoop fix instruction');
  lines.push('');
  lines.push(`- Verdict: **${verdict.overall.toUpperCase()}** — ${failures.length} of ${verdict.claims.length} claims not proven`);
  lines.push(`- Agent claim contradicted by evidence: ${verdict.agent_claim_contradicted ? 'yes' : 'no'}`);
  lines.push(`- Run: ${runId} · Fix loop attempt: ${attemptNumber}`);
  if (verdict.mock) lines.push('- Judge mode: MOCK (offline plumbing test, NOT Step 5)');
  lines.push('');
  lines.push(`Summary: ${verdict.summary}`);
  lines.push('');
  lines.push('## Original request');
  lines.push(truncate(request, 3000));
  lines.push('');
  lines.push('## Claims that need work');
  for (const c of failures) {
    const ts = c.timestamps?.length ? c.timestamps.join(', ') : 'no timestamp';
    lines.push('');
    lines.push(`### ${c.id} — ${c.verdict.toUpperCase()} (video ${ts}, confidence ${c.confidence})`);
    lines.push(`- Claim: ${c.claim}`);
    lines.push(`- Observed: ${c.observed}`);
    lines.push(`- Why it failed: ${c.reason}`);
    lines.push(`- Required fix: ${c.fix_instruction}`);
  }
  if (passes.length) {
    lines.push('');
    lines.push('## Claims that passed (keep them working; do not regress)');
    for (const c of passes) lines.push(`- ${c.id}: ${c.claim} (video ${c.timestamps.join(', ') || 'n/a'})`);
  }
  lines.push('');
  lines.push('## Next step for the coding agent');
  lines.push('1. Fix every failed/unverified claim above in the app code.');
  lines.push('2. Re-run the exact same ProofLoop scenario (same request, same done claims) to re-record video evidence.');
  lines.push(`3. Stop when all claims pass, or stop after the configured maximum of ${maxLoops} verification attempts total (initial + up to ${Math.max(0, maxLoops - 1)} fix loops) and report the remaining failures honestly.`);
  lines.push('');
  const markdown = lines.join('\n');
  const structured = {
    schema: 'proofloop.fix-instruction.v1',
    runId,
    attemptNumber,
    overall: verdict.overall,
    mock: Boolean(verdict.mock),
    agent_claim_contradicted: verdict.agent_claim_contradicted,
    summary: verdict.summary,
    request: truncate(request, 3000),
    doneMessage: truncate(doneMessage, 3000),
    failedClaims: failures.map((c) => ({
      id: c.id,
      verdict: c.verdict,
      claim: c.claim,
      timestamps: c.timestamps,
      observed: c.observed,
      reason: c.reason,
      fix_instruction: c.fix_instruction,
    })),
    passingClaims: passes.map((c) => ({ id: c.id, claim: c.claim, timestamps: c.timestamps })),
    maxLoops,
    maxFixLoops: Math.max(0, maxLoops - 1),
    loopPolicy: 'maxLoops is the maximum total verification attempts (initial verification + up to maxLoops-1 fix loops).',
  };
  return { markdown, structured };
}

export { StepFunError };
