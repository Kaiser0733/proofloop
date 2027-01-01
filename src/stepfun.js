import { sleep, truncate } from './util.js';

export const DEFAULT_STEP_API_BASE = 'https://api.stepfun.ai/v1';
export const DEFAULT_MODEL = 'step-5';

export class StepFunError extends Error {
  constructor(message, { status = null, body = '', retryable = false, retryAfterMs = null, timeout = false } = {}) {
    super(message);
    this.name = 'StepFunError';
    this.status = status;
    this.body = body;
    this.retryable = retryable;
    this.retryAfterMs = retryAfterMs;
    this.timeout = timeout;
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

function redactSecret(text, secret) {
  const raw = String(text ?? '');
  if (!secret || secret.length < 4) return raw;
  return raw.split(secret).join('<redacted-api-key>');
}

/** Parse a Retry-After header (seconds or HTTP date) into milliseconds, or null. */
export function parseRetryAfterMs(value) {
  if (value === null || value === undefined) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  if (/^\d+(?:\.\d+)?$/.test(raw)) {
    const ms = Number(raw) * 1000;
    return Number.isFinite(ms) ? Math.max(0, Math.round(ms)) : null;
  }
  const at = Date.parse(raw);
  if (!Number.isFinite(at)) return null;
  return Math.max(0, at - Date.now());
}

function retryBaseMs() {
  const configured = Number(process.env.PROOFLOOP_RETRY_BASE_MS);
  return Number.isFinite(configured) && configured >= 0 ? configured : 1500;
}

function retryDelayMs(attempt, err) {
  const base = retryBaseMs() * (attempt + 1);
  const fromHeader = Number.isFinite(err?.retryAfterMs) ? err.retryAfterMs : 0;
  const cappedHeader = Math.min(fromHeader, 30000);
  return Math.max(base, cappedHeader);
}

function messageParts(message) {
  const rawContent = message?.content;
  let content = '';
  if (typeof rawContent === 'string') content = rawContent;
  else if (Array.isArray(rawContent)) {
    content = rawContent
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        return '';
      })
      .join('');
  } else if (rawContent && typeof rawContent === 'object') {
    content = typeof rawContent.text === 'string' ? rawContent.text : JSON.stringify(rawContent);
  } else if (rawContent !== null && rawContent !== undefined) {
    content = String(rawContent);
  }
  const reasoning = typeof message?.reasoning === 'string'
    ? message.reasoning
    : (typeof message?.reasoning_content === 'string' ? message.reasoning_content : '');
  return { content, reasoning };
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
        const retryable = res.status === 408 || res.status === 425 || res.status === 429 || res.status >= 500;
        const err = new StepFunError(
          `StepFun API HTTP ${res.status}: ${truncate(redactSecret(text, cfg.apiKey), 400)}`,
          {
            status: res.status,
            body: redactSecret(text, cfg.apiKey),
            retryable,
            retryAfterMs: parseRetryAfterMs(res.headers.get('retry-after')),
          },
        );
        if (!err.retryable || attempt === maxRetries) throw err;
        lastError = err;
        await sleep(retryDelayMs(attempt, err));
        continue;
      }
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        throw new StepFunError(
          `StepFun API returned non-JSON response: ${truncate(redactSecret(text, cfg.apiKey), 300)}`,
          { status: res.status, body: redactSecret(text, cfg.apiKey), retryable: true },
        );
      }
      if (!Array.isArray(json.choices) || json.choices.length === 0) {
        const message = json?.error?.message || json?.message || 'no choices in response';
        throw new StepFunError(
          `StepFun API returned no choices: ${truncate(redactSecret(message, cfg.apiKey), 300)}`,
          { status: res.status, body: truncate(redactSecret(text, cfg.apiKey), 1000), retryable: true },
        );
      }
      const choice = json.choices[0];
      const message = choice?.message || {};
      const { content, reasoning } = messageParts(message);
      return {
        content,
        reasoning,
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
        const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
        const cause = err?.cause?.code || err?.cause?.message;
        const message = isTimeout
          ? `StepFun API request timed out after ${timeoutMs}ms`
          : `StepFun API request failed: ${err?.message || err}${cause ? ` (${cause})` : ''}`;
        lastError = new StepFunError(redactSecret(message, cfg.apiKey), { retryable: true, timeout: isTimeout });
        if (attempt === maxRetries) throw lastError;
      }
      await sleep(retryDelayMs(attempt, lastError));
    }
  }
  throw lastError;
}
