import { sleep, truncate } from './util.js';

export const DEFAULT_STEP_API_BASE = 'https://api.stepfun.ai/v1';
export const DEFAULT_MODEL = 'step-5';

export class StepFunError extends Error {
  constructor(message, { status = null, body = '', retryable = false } = {}) {
    super(message);
    this.name = 'StepFunError';
    this.status = status;
    this.body = body;
    this.retryable = retryable;
  }
}

export function resolveStepConfig({ apiBase, apiKey, model } = {}) {
  const resolvedBase = String(apiBase || process.env.STEP_API_BASE || DEFAULT_STEP_API_BASE).replace(/\/+$/, '');
  const resolvedKey = apiKey !== undefined ? apiKey : (process.env.STEP_API_KEY || '');
  const resolvedModel = model || process.env.PROOFLOOP_MODEL || DEFAULT_MODEL;
  return {
    apiBase: resolvedBase,
    apiKey: resolvedKey,
    model: resolvedModel,
  };
}

/**
 * OpenAI-compatible Chat Completions call to StepFun.
 * The shipped plugin never embeds a key: callers must supply STEP_API_KEY
 * (or pass apiKey) unless they explicitly run the offline mock judge.
 */
export async function chatCompletion(cfg, body, { timeoutMs = 300000, maxRetries = 2 } = {}) {
  if (!cfg.apiKey) {
    throw new StepFunError(
      'STEP_API_KEY is not set. Export STEP_API_KEY (StepFun API key) before running the Step 5 judge, ' +
      'or use --judge mock for offline plumbing tests.',
      { retryable: false },
    );
  }
  const url = `${cfg.apiBase}/chat/completions`;
  const payload = { ...body, model: body.model || cfg.model };
  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const started = Date.now();
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await res.text();
      const latencyMs = Date.now() - started;
      if (!res.ok) {
        const err = new StepFunError(
          `StepFun API HTTP ${res.status}: ${truncate(text, 400)}`,
          { status: res.status, body: text, retryable: res.status === 429 || res.status >= 500 },
        );
        if (!err.retryable || attempt === maxRetries) throw err;
        lastError = err;
        await sleep(1500 * (attempt + 1));
        continue;
      }
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        throw new StepFunError(`StepFun API returned non-JSON response: ${truncate(text, 300)}`, { status: res.status, body: text, retryable: false });
      }
      const choice = json.choices?.[0];
      const message = choice?.message || {};
      return {
        content: typeof message.content === 'string' ? message.content : '',
        reasoning: typeof message.reasoning === 'string' ? message.reasoning : '',
        finishReason: choice?.finish_reason ?? null,
        model: json.model || payload.model,
        id: json.id || null,
        usage: json.usage || null,
        latencyMs,
        httpStatus: res.status,
      };
    } catch (err) {
      if (err instanceof StepFunError) {
        if (!err.retryable || attempt === maxRetries) throw err;
        lastError = err;
      } else {
        // Network error / timeout: retry cautiously.
        lastError = new StepFunError(
          `StepFun API request failed: ${err?.message || err}`,
          { retryable: true },
        );
        if (attempt === maxRetries) throw lastError;
      }
      await sleep(1500 * (attempt + 1));
    }
  }
  throw lastError;
}
