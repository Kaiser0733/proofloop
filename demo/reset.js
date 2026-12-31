#!/usr/bin/env node
/** Reset the Ledgerly demo app to its shipped broken-login variant. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const variantFile = path.join(__dirname, 'app', '.variant');
try {
  fs.rmSync(variantFile, { force: true });
  console.log('Ledgerly demo reset: variant=broken (default, no .variant file)');
} catch (err) {
  console.error('Failed to reset demo variant:', err.message);
  process.exit(1);
}
