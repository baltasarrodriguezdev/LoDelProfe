import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const frontendRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const workerPath = join(frontendRoot, 'dist/frontend/browser/ngsw-worker.js');
const cloudflareHeaders = readFileSync(join(frontendRoot, 'src/_headers'), 'utf8');
const vercelConfig = JSON.parse(readFileSync(join(frontendRoot, '../vercel.json'), 'utf8'));
const vercelCsp = vercelConfig.headers
  .flatMap((route) => route.headers)
  .find((header) => header.key === 'Content-Security-Policy')?.value;

if (!vercelCsp) throw new Error('Falta Content-Security-Policy en vercel.json');

const revision = createHash('sha256')
  .update(cloudflareHeaders)
  .update(vercelCsp)
  .digest('hex')
  .slice(0, 16);
const marker = `\n// Lo del Profe CSP revision ${revision}\n`;
const previousMarker = /\n\/\/ Lo del Profe CSP revision [a-f0-9]{16}\n$/;
const worker = readFileSync(workerPath, 'utf8').replace(previousMarker, '');

// The browser reinstalls a service worker only when its script bytes change.
writeFileSync(workerPath, worker + marker);
