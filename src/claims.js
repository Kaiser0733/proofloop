import { truncate } from './util.js';

export const CLAIMS_SYSTEM_PROMPT = `You are ProofLoop's claim extractor. Read the original user request and the coding agent's "done" message. Extract every concrete, externally observable claim the agent makes about the web app's behavior into an atomic verification checklist.

Rules:
- Only extract claims that the done message actually asserts (or unambiguously implies) about what now works. Never invent claims.
- Each claim must be one observable behavior that a browser walkthrough or network/console evidence can confirm or refute.
- Prefer concrete, testable phrasing: include exact credentials, routes, labels, error strings, viewport sizes, and expected end states mentioned by the agent.
- Include a claim from the original request only if the done message asserts it is done.
- 3 to 8 claims, ordered by user-visible priority (main flow first).
- Return STRICT JSON only, no markdown, matching this exact shape:
{"claims":[{"id":"C1","text":"...","category":"flow|validation|session|auth|responsive|secondary","how_to_verify":"..."}]}`;

export function buildClaimsUserMessage({ request, doneMessage }) {
  return `ORIGINAL USER REQUEST:\n${truncate(request, 8000)}\n\nAGENT "DONE" MESSAGE:\n${truncate(doneMessage, 8000)}`;
}

/** Extract a JSON value from model output that may contain code fences or prose. */
export function extractJson(text) {
  const raw = String(text ?? '').trim();
  if (!raw) throw new Error('Model returned empty content');
  const candidates = [];
  candidates.push(raw);
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) candidates.push(fenced[1].trim());
  const first = raw.indexOf('{');
  const last = raw.lastIndexOf('}');
  if (first !== -1 && last !== -1 && last > first) candidates.push(raw.slice(first, last + 1));
  for (const c of candidates) {
    try {
      const parsed = JSON.parse(c);
      if (parsed && typeof parsed === 'object') return parsed;
    } catch { /* try next */ }
  }
  throw new Error(`Could not parse strict JSON from model output: ${truncate(raw, 300)}`);
}

export function normalizeClaims(parsed) {
  let list = Array.isArray(parsed) ? parsed : parsed?.claims;
  if (!Array.isArray(list)) throw new Error('Claims JSON is missing a "claims" array');
  const clean = [];
  const seenTexts = new Set();
  for (const entry of list) {
    const text = typeof entry === 'string' ? entry : entry?.text ?? entry?.claim;
    if (typeof text !== 'string' || !text.trim()) continue;
    const normText = text.trim().replace(/\s+/g, ' ');
    const key = normText.toLowerCase();
    if (seenTexts.has(key)) continue;
    seenTexts.add(key);
    let category = typeof entry === 'object' ? String(entry.category || 'flow').toLowerCase() : 'flow';
    if (!/^[a-z-]+$/.test(category)) category = 'flow';
    clean.push({
      id: `C${clean.length + 1}`,
      text: normText,
      category,
      how_to_verify: typeof entry === 'object' && entry.how_to_verify ? String(entry.how_to_verify).trim() : null,
    });
    if (clean.length >= 10) break;
  }
  if (clean.length === 0) throw new Error('Claims JSON did not contain any usable claims');
  return clean;
}

/**
 * Offline mock claim extraction: uses scenario-provided claims when available,
 * otherwise treats bullet lines of the done message as claims.
 * Mock output is always labelled as mock and is never used in real verdicts.
 */
export function mockExtractClaims({ doneMessage, mockClaims }) {
  if (Array.isArray(mockClaims) && mockClaims.length) {
    return normalizeClaims({ claims: mockClaims });
  }
  const rawLines = String(doneMessage || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  // Prefer explicit list items over intro/outro prose when the done message has them.
  const bulletLines = rawLines.filter((l) => /^(?:[-*•]|\d+[.)]|✅|✔️)/.test(l));
  const source = bulletLines.length ? bulletLines : rawLines;
  const lines = source
    .map((l) => l.replace(/^\s*(?:[-*•✅✔️]|\d+[.)])\s*/, '').trim())
    .filter((l) => l.length > 12);
  if (lines.length === 0) throw new Error('Mock extractor found no claims in the done message; supply scenario.mockClaims');
  return normalizeClaims({ claims: lines.slice(0, 8).map((text) => ({ text })) });
}
