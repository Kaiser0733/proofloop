import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadScenario, recordAttempt } from './recorder.js';
import { extractClaims, judgeEvidence, buildFixInstruction } from './judge.js';
import { resolveStepConfig } from './stepfun.js';
import { generateReceipt } from './receipt.js';
import { ensureDir, formatMMSS, readJson, readText, shortId, slugTime, truncate, writeJson, writeText } from './util.js';

function pickMockKeyframes(evidence, scenario, max = 8) {
  const kfs = evidence.keyframes || [];
  if (kfs.length <= max) return kfs;
  const preferredIds = Array.isArray(scenario?.judgeKeyframes) ? scenario.judgeKeyframes : null;
  let chosen = [];
  if (preferredIds) {
    const byStep = new Map(kfs.map((k) => [k.stepId, k]));
    chosen = preferredIds.map((id) => byStep.get(id)).filter(Boolean);
  }
  for (const kf of kfs) {
    if (chosen.length >= max) break;
    if (!chosen.includes(kf)) chosen.push(kf);
  }
  return chosen.slice(0, max).sort((a, b) => a.tMs - b.tMs);
}

function parseMockOutcomes(raw) {
  if (!raw) return [];
  return String(raw).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
}

function runFixCommand({ command, fixFile, attemptNumber, runDir, cwd, log }) {
  const logFile = path.join(runDir, `fix-attempt-${attemptNumber}.log`);
  log(`running fix command: ${command}`);
  const result = spawnSync(command, {
    shell: true,
    cwd,
    encoding: 'utf8',
    timeout: 600000,
    env: {
      ...process.env,
      PROOFLOOP_FIX_FILE: fixFile,
      PROOFLOOP_ATTEMPT: String(attemptNumber),
      PROOFLOOP_RUN_DIR: runDir,
    },
  });
  const output = [
    `$ ${command}`,
    `# exit status: ${result.status}, signal: ${result.signal || 'none'}`,
    '--- stdout ---',
    result.stdout || '',
    '--- stderr ---',
    result.stderr || '',
  ].join('\n');
  writeText(logFile, output);
  const ok = result.status === 0;
  log(`fix command ${ok ? 'succeeded' : 'failed'} (exit ${result.status}) -> ${path.basename(logFile)}`);
  return { ok, status: result.status, signal: result.signal, logFile, stdout: result.stdout, stderr: result.stderr };
}

/**
 * Verify one agent "done" claim set against a scenario, optionally looping
 * through up to maxLoops verification attempts (initial + fix loops) with a
 * fix command standing in for the coding agent.
 */
export async function runVerify({
  scenarioPath,
  requestFile,
  doneFile,
  outDir,
  judgeMode = 'step-5',
  model,
  apiBase,
  apiKey,
  maxLoops = 3,
  fixCmd = null,
  mockOutcomes = null,
  mockFailClaims = null,
  videoMode = null,
  fps = null,
  chrome = null,
  headless = true,
  bridge = null,
  keepFrames = false,
  force = false,
  cwd = process.cwd(),
  log = console.log,
}) {
  if (!scenarioPath) throw new Error('--scenario is required');
  if (!requestFile) throw new Error('--request-file is required');
  if (!doneFile) throw new Error('--done-file is required');
  if (!['step-5', 'mock'].includes(judgeMode)) throw new Error(`Unknown judge mode "${judgeMode}" (use step-5 or mock)`);
  const maxAttempts = Math.max(1, Math.min(10, Number(maxLoops) || 3));
  const { scenario, scenarioPath: absScenario } = loadScenario(scenarioPath);
  const request = readText(path.resolve(cwd, requestFile));
  const doneMessage = readText(path.resolve(cwd, doneFile));

  const stepCfg = resolveStepConfig({ apiBase, apiKey, model });
  if (judgeMode === 'step-5' && !stepCfg.apiKey) {
    throw new Error(
      'STEP_API_KEY is not set. Export your StepFun API key (or pass --api-key) for Step 5 judging, ' +
      'or run with --judge mock for offline plumbing tests. Never hardcode API keys in the plugin.',
    );
  }

  const runId = shortId('pl');
  const resolvedOut = path.resolve(cwd, outDir || path.join('runs', `${slugTime()}-${scenario.name || 'run'}`));
  if (fs.existsSync(resolvedOut)) {
    const entries = fs.readdirSync(resolvedOut);
    if (entries.length > 0) {
      if (!force) {
        throw new Error(`Output directory already exists and is not empty: ${resolvedOut}. Pass --force to overwrite or choose another --out.`);
      }
      fs.rmSync(resolvedOut, { recursive: true, force: true });
    }
  }
  ensureDir(resolvedOut);
  const createdAt = new Date().toISOString();
  log(`ProofLoop run ${runId} · scenario="${scenario.name}" · judge=${judgeMode}${judgeMode === 'step-5' ? ` (${stepCfg.model})` : ''} · maxLoops=${maxAttempts}`);

  const usageEntries = [];
  let currentAttempt = 0;
  const onUsage = (call, meta, body, content, reasoning) => {
    const requestSummary = {
      model: body.model,
      response_format: body.response_format,
      temperature: body.temperature,
      max_tokens: body.max_tokens,
      reasoning_effort: body.reasoning_effort,
      messageCount: body.messages?.length,
      videoIncluded: Array.isArray(body.messages?.[1]?.content) && body.messages[1].content.some((p) => p.type === 'video_url'),
      keyframeCount: Array.isArray(body.messages?.[1]?.content) ? body.messages[1].content.filter((p) => p.type === 'image_url').length : 0,
    };
    usageEntries.push({
      call,
      attempt: currentAttempt || null,
      provider: meta.mock ? 'mock' : 'stepfun',
      mode: meta.mode,
      model: meta.model,
      mock: Boolean(meta.mock),
      latencyMs: meta.latencyMs,
      apiLatencyMs: meta.apiLatencyMs ?? null,
      usage: meta.usage || null,
      responseId: meta.responseId || null,
      reasoningEffort: meta.reasoningEffort || null,
      responseChars: typeof content === 'string' ? content.length : 0,
      reasoningChars: typeof reasoning === 'string' ? reasoning.length : (meta.reasoningChars || 0),
      request: requestSummary,
    });
  };

  // 1) Extract the claim checklist once for this request + done message.
  const mockClaims = Array.isArray(scenario.mockClaims) ? scenario.mockClaims : undefined;
  const claimsResult = await extractClaims({
    judgeMode, stepCfg, request, doneMessage, mockClaims, onUsage,
  });
  const claims = claimsResult.claims;
  const claimsDoc = {
    schema: 'proofloop.claims.v1',
    runId,
    extractedAt: new Date().toISOString(),
    extraction: claimsResult.meta,
    claims,
  };
  writeJson(path.join(resolvedOut, 'claims.json'), claimsDoc);
  log(`extracted ${claims.length} claims:`);
  for (const c of claims) log(`  ${c.id}: ${c.text}`);

  const outcomes = parseMockOutcomes(mockOutcomes || scenario.mockOutcomes);
  const failClaimsList = mockFailClaims
    ? String(mockFailClaims).split(',').map((s) => s.trim()).filter(Boolean)
    : (Array.isArray(scenario.mockFailClaims) ? scenario.mockFailClaims : null);

  const run = {
    schema: 'proofloop.run.v1',
    runId,
    createdAt,
    finishedAt: null,
    scenario: scenario.name || path.basename(absScenario),
    scenarioPath: absScenario,
    judge: { mode: judgeMode, model: judgeMode === 'step-5' ? stepCfg.model : 'mock', mock: judgeMode === 'mock' },
    maxLoops: maxAttempts,
    loopPolicy: 'maxLoops is the maximum total verification attempts (initial verification + up to maxLoops-1 fix loops).',
    requestFile: path.resolve(cwd, requestFile),
    doneFile: path.resolve(cwd, doneFile),
    videoMode: videoMode || scenario.video?.mode || 'frames',
    attempts: [],
    overall: null,
    finalAttempt: null,
    finalReceipt: null,
    fixLoopsUsed: 0,
    usage: null,
  };
  writeJson(path.join(resolvedOut, 'run.json'), run);

  let exitCode = 2;
  let finalRunRecord = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    currentAttempt = attempt;
    const attemptDir = ensureDir(path.join(resolvedOut, `attempt-${attempt}`));
    writeText(path.join(attemptDir, 'request.md'), request);
    writeText(path.join(attemptDir, 'done.md'), doneMessage);
    writeJson(path.join(attemptDir, 'claims.json'), claimsDoc);
    log('');
    log(`=== Attempt ${attempt}/${maxAttempts}: recording walkthrough ===`);

    const recordResult = await recordAttempt({
      scenario,
      scenarioPath: absScenario,
      outDir: attemptDir,
      cwd,
      options: {
        videoMode: videoMode || undefined,
        fps: fps || undefined,
        chrome: chrome || undefined,
        headless,
        bridge: bridge === null ? undefined : Boolean(bridge),
        keepFrames,
        runId,
      },
      log,
    });
    const evidence = recordResult.evidence;

    const selected = pickMockKeyframes(evidence, scenario, scenario.judgeKeyframeLimit || 12);
    const keyframesForJudge = selected.map((kf) => ({ ...kf, file: path.join(attemptDir, kf.file) }));
    log(`=== Attempt ${attempt}/${maxAttempts}: judging ${claims.length} claims with ${judgeMode === 'mock' ? 'MOCK judge' : `Step 5 (${stepCfg.model})`} ===`);

    const mockOutcome = judgeMode === 'mock'
      ? (outcomes[Math.min(attempt - 1, Math.max(0, outcomes.length - 1))] || 'pass')
      : null;
    let judged;
    try {
      judged = await judgeEvidence({
        judgeMode,
        stepCfg,
        request,
        doneMessage,
        claims,
        evidence,
        keyframes: keyframesForJudge,
        videoFile: path.join(attemptDir, 'video.mp4'),
        mockOutcome,
        mockFailIds: failClaimsList,
        onUsage,
      });
    } catch (err) {
      evidence.errors.push({ stepId: 'judge', tMs: evidence.durationMs, message: err?.message || String(err) });
      writeJson(path.join(attemptDir, 'evidence.json'), evidence);
      throw err;
    }
    const { verdict, meta: judgeMeta, raw: judgeRaw } = judged;

    const verdictDoc = {
      schema: 'proofloop.verdict.v1',
      runId,
      attemptNumber: attempt,
      judgedAt: new Date().toISOString(),
      judge: judgeMeta,
      ...verdict,
    };
    writeJson(path.join(attemptDir, 'verdict.json'), verdictDoc);
    writeJson(path.join(attemptDir, 'judge-response.json'), {
      schema: 'proofloop.judge-response.v1',
      judge: judgeMeta,
      content: judgeRaw.content ?? null,
      reasoningChars: judgeRaw.reasoningChars ?? 0,
      parsed: judgeRaw.parsed ?? null,
    });

    log(`verdict: ${verdict.overall.toUpperCase()} — ${verdict.claims.filter((c) => c.verdict === 'pass').length}/${verdict.claims.length} passed${verdict.agent_claim_contradicted ? ' · agent claim contradicted' : ''}`);
    for (const c of verdict.claims) {
      log(`  ${c.id} ${c.verdict.toUpperCase().padEnd(10)} ${c.timestamps.join(', ') || 'no-ts'}  ${c.claim}`);
    }
    log(`  summary: ${verdict.summary}`);

    let fix = null;
    if (verdict.overall !== 'pass') {
      fix = buildFixInstruction({ runId, attemptNumber: attempt, request, doneMessage, claims, verdict, maxLoops: maxAttempts });
      writeText(path.join(attemptDir, 'fix-instruction.md'), fix.markdown);
      writeJson(path.join(attemptDir, 'fix-instruction.json'), fix.structured);
      log(`fix instruction written: ${path.join(attemptDir, 'fix-instruction.md')}`);
    }

    const receipt = generateReceipt({
      attemptDir,
      attemptNumber: attempt,
      runId,
      evidence,
      verdict: verdictDoc,
      claims,
      request,
      doneMessage,
      judgeMeta,
      fixInstruction: fix ? fix.markdown : null,
    });

    const attemptRecord = {
      attempt,
      dir: path.relative(resolvedOut, attemptDir).split(path.sep).join('/'),
      recordedAt: evidence.startedAt,
      recordingMs: evidence.durationMs,
      video: evidence.video,
      steps: evidence.steps.length,
      keyframes: evidence.keyframes.length,
      consoleErrors: evidence.console.filter((c) => c.type === 'error').length,
      deadClicks: evidence.deadClicks.length,
      judge: judgeMeta,
      overall: verdict.overall,
      agent_claim_contradicted: verdict.agent_claim_contradicted,
      summary: verdict.summary,
      passCount: verdict.claims.filter((c) => c.verdict === 'pass').length,
      failCount: verdict.claims.filter((c) => c.verdict === 'fail').length,
      unverifiedCount: verdict.claims.filter((c) => c.verdict === 'unverified').length,
      claimVerdicts: verdict.claims.map((c) => ({ id: c.id, verdict: c.verdict, timestamps: c.timestamps, confidence: c.confidence })),
      receipt: path.relative(resolvedOut, receipt.htmlFile).split(path.sep).join('/'),
      fixInstruction: fix ? path.relative(resolvedOut, path.join(attemptDir, 'fix-instruction.md')).split(path.sep).join('/') : null,
      fixCommand: null,
    };
    run.attempts.push(attemptRecord);
    run.overall = verdict.overall;
    run.finalAttempt = attempt;
    run.finalReceipt = attemptRecord.receipt;
    run.usage = summarizeUsage(usageEntries);
    writeJson(path.join(resolvedOut, 'run.json'), run);
    finalRunRecord = attemptRecord;

    if (verdict.overall === 'pass') {
      exitCode = 0;
      log('PASS: all claims verified. Receipt: ' + receipt.htmlFile);
      break;
    }

    if (attempt >= maxAttempts) {
      log(`FAIL: max verification attempts (${maxAttempts}) reached. Receipt: ${receipt.htmlFile}`);
      exitCode = 2;
      break;
    }

    if (!fixCmd) {
      log('FAIL: no --fix-cmd provided, stopping after writing the fix instruction.');
      exitCode = 2;
      break;
    }

    run.fixLoopsUsed += 1;
    const fixResult = runFixCommand({
      command: fixCmd,
      fixFile: path.join(attemptDir, 'fix-instruction.md'),
      attemptNumber: attempt,
      runDir: resolvedOut,
      cwd,
      log,
    });
    attemptRecord.fixCommand = {
      command: fixCmd,
      exitCode: fixResult.status,
      signal: fixResult.signal,
      log: path.relative(resolvedOut, fixResult.logFile).split(path.sep).join('/'),
    };
    writeJson(path.join(resolvedOut, 'run.json'), run);
    if (!fixResult.ok) {
      log(`FAIL: fix command exited with status ${fixResult.status}; stopping loop.`);
      exitCode = 1;
      break;
    }
  }

  run.finishedAt = new Date().toISOString();
  run.overall = finalRunRecord?.overall || run.overall;
  run.fixLoopsUsed = Math.min(run.fixLoopsUsed, maxAttempts - 1);
  run.usage = summarizeUsage(usageEntries);
  if (finalRunRecord?.receipt) {
    const srcReceiptDir = path.dirname(path.join(resolvedOut, finalRunRecord.receipt));
    const destReceiptDir = path.join(resolvedOut, 'final-receipt');
    if (fs.existsSync(srcReceiptDir)) {
      fs.rmSync(destReceiptDir, { recursive: true, force: true });
      fs.cpSync(srcReceiptDir, destReceiptDir, { recursive: true });
      run.finalReceipt = 'final-receipt/index.html';
    }
  }
  writeJson(path.join(resolvedOut, 'run.json'), run);
  writeJson(path.join(resolvedOut, 'usage.json'), {
    schema: 'proofloop.usage.v1',
    runId,
    judgeMode,
    mock: judgeMode === 'mock',
    totals: run.usage,
    calls: usageEntries,
  });
  log('');
  log(`run complete: overall=${run.overall} attempts=${run.attempts.length} fixLoops=${run.fixLoopsUsed} -> ${path.join(resolvedOut, 'run.json')}`);
  if (judgeMode === 'mock') log('NOTE: this run used the MOCK judge. It is an offline plumbing test, not a Step 5 verdict.');
  return { run, runFile: path.join(resolvedOut, 'run.json'), runDir: resolvedOut, exitCode };
}

export function summarizeUsage(entries) {
  const totals = {
    calls: entries.length,
    step5Calls: entries.filter((e) => !e.mock).length,
    mockCalls: entries.filter((e) => e.mock).length,
    prompt_tokens: 0,
    completion_tokens: 0,
    total_tokens: 0,
    latencyMs: 0,
  };
  for (const e of entries) {
    totals.latencyMs += e.latencyMs || 0;
    if (e.usage) {
      totals.prompt_tokens += Number(e.usage.prompt_tokens || 0);
      totals.completion_tokens += Number(e.usage.completion_tokens || 0);
      totals.total_tokens += Number(e.usage.total_tokens || 0);
    }
  }
  return totals;
}

export function regenerateReceiptForAttempt({ attemptDir, cwd = process.cwd() }) {
  const dir = path.resolve(cwd, attemptDir);
  const evidence = readJson(path.join(dir, 'evidence.json'));
  const verdictDoc = readJson(path.join(dir, 'verdict.json'));
  const claimsDoc = readJson(path.join(dir, 'claims.json'));
  const request = readText(path.join(dir, 'request.md'));
  const doneMessage = readText(path.join(dir, 'done.md'));
  const judgeMeta = verdictDoc.judge || null;
  const fix = verdictDoc.overall !== 'pass' && fs.existsSync(path.join(dir, 'fix-instruction.md'))
    ? readText(path.join(dir, 'fix-instruction.md'))
    : null;
  const attemptNumber = verdictDoc.attemptNumber || 1;
  const runId = verdictDoc.runId || evidence.runId || '';
  const receipt = generateReceipt({
    attemptDir: dir,
    attemptNumber,
    runId,
    evidence,
    verdict: verdictDoc,
    claims: claimsDoc.claims || [],
    request,
    doneMessage,
    judgeMeta,
    fixInstruction: fix,
  });
  return receipt;
}

export async function runRecordOnly({ scenarioPath, outDir, videoMode, fps, chrome, headless, bridge, keepFrames, cwd = process.cwd(), log = console.log }) {
  const { scenario, scenarioPath: absScenario } = loadScenario(scenarioPath);
  const resolvedOut = path.resolve(cwd, outDir || path.join('runs', `${slugTime()}-${scenario.name || 'record'}`));
  ensureDir(resolvedOut);
  const res = await recordAttempt({
    scenario,
    scenarioPath: absScenario,
    outDir: resolvedOut,
    cwd,
    options: {
      videoMode: videoMode || undefined,
      fps: fps || undefined,
      chrome: chrome || undefined,
      headless,
      bridge: bridge === null ? undefined : Boolean(bridge),
      keepFrames,
    },
    log,
  });
  return { ...res, exitCode: 0 };
}

export { truncate, formatMMSS };
