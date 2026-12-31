#!/usr/bin/env node
/**
 * Demo stand-in for the coding agent's fix step.
 *
 * ProofLoop's failed verdict is written to PROOFLOOP_FIX_FILE; a real coding
 * agent would read that instruction and patch the app. For the reproducible
 * demo, the fix is already implemented as the "fixed" variant in
 * demo/app/server.js (POST /api/login returns the session token in its JSON
 * response). This script applies that one-line fix by switching the runtime
 * variant so the next ProofLoop attempt verifies the corrected app.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const variantFile = path.join(__dirname, 'app', '.variant');
const fixFile = process.env.PROOFLOOP_FIX_FILE || '';

fs.writeFileSync(variantFile, 'fixed\n', 'utf8');

console.log('demo coding agent: applying fix');
console.log('  change: POST /api/login now returns { ok: true, token, user } so the browser can store the session and reach /dashboard');
if (fixFile && fs.existsSync(fixFile)) {
  const text = fs.readFileSync(fixFile, 'utf8');
  const failed = [...text.matchAll(/^### (C\d+) — (FAIL|UNVERIFIED)/gm)].map((m) => `${m[1]} (${m[2]})`);
  console.log(`  fix instruction consumed: ${fixFile}`);
  console.log(`  failed claims addressed: ${failed.join(', ') || 'none listed'}`);
} else {
  console.log('  warning: PROOFLOOP_FIX_FILE not provided or missing');
}
console.log(`  app variant is now: fixed (${variantFile})`);
