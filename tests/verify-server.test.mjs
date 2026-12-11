// Verify must work while the first scan is still running, and must never
// return a stale verdict for a different mint. The server is spawned as a
// child with state/scan.json temporarily hidden (no key set: cached
// CoinGecko responses only) so /api/verify runs in scan-not-ready mode.
import test from 'node:test';
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { renameSync, existsSync } from 'node:fs';
import { readFileSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url).pathname;
const FAKE = 'BonkUg9t46HnxF4erZzmnB4Ae6oEcDS4V66zqUoUhwWY';
const CANON = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const RANDOM = '11111111111111111111111111111111';
const PORT = 4199;
const BASE = `http://127.0.0.1:${PORT}`;

let child, scanBackedUp = false;
async function waitUp() {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) return; } catch {}
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error('server did not come up');
}
async function verify(mint) {
  const r = await fetch(BASE + '/api/verify?mint=' + encodeURIComponent(mint));
  assert.equal(r.status, 200, `verify ${mint} should be 200, not blocked by the scan`);
  return r.json();
}

test('verify works with no scan ready', { timeout: 60000 }, async (t) => {
  const scanPath = ROOT + 'state/scan.json';
  if (existsSync(scanPath)) { renameSync(scanPath, ROOT + 'state/scan.json.bak-test'); scanBackedUp = true; }
  t.after(() => {
    if (scanBackedUp) renameSync(ROOT + 'state/scan.json.bak-test', scanPath);
    if (child) child.kill('SIGTERM');
  });
  child = spawn('node', ['src/server.mjs'], { cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), COINGECKO_API_KEY: '' }, stdio: 'ignore' });
  await waitUp();
  const health = await (await fetch(BASE + '/api/health')).json();
  assert.equal(health.scan_ready, false, 'test precondition: no scan ready');

  const fake = await verify(FAKE);
  assert.equal(fake.verdict, 'IMPOSTOR', 'cached-info impostor must be IMPOSTOR while scan runs');
  assert.equal(fake.mint, FAKE);
  assert.equal(fake.scan_ready, false);

  const canon = await verify(CANON);
  assert.equal(canon.verdict, 'CANONICAL');
  assert.equal(canon.mint, CANON, 'second verify must be bound to the second mint, not the first result');

  const random = await verify(RANDOM);
  assert.equal(random.verdict, 'UNKNOWN', 'random mint with no data is UNKNOWN, not a stale verdict');
  assert.match(random.reasons.join(' '), /lookup failed/, 'UNKNOWN must say why the lookup failed');
  assert.equal(random.mint, RANDOM);

  const invalid = await verify('hello');
  assert.equal(invalid.verdict, 'INVALID');
});

test('checking UI is big, clears stale results, and never reloads', () => {
  const html = readFileSync(ROOT + 'public/index.html', 'utf8');
  assert.match(html, /CHECKING MINT…/, 'big CHECKING heading');
  assert.match(html, /Still checking CoinGecko…/, 'slow-lookup line after 3s');
  assert.match(html, /class="spin"/, 'visible spinner');
  assert.match(html, /verifySeq/, 'only the newest check may paint');
  assert.match(html, /btn\.disabled=true; btn\.textContent='Checking…'/, 'button becomes Checking… and disables');
  assert.match(html, /addEventListener\('input'/, 'typing clears the old result at once');
  assert.doesNotMatch(html, /setTimeout\(\(\)=>location\.reload/, 'no automatic reload that wipes the verify panel (only the explicit ENABLE MOTION click reloads, by user choice)');
  assert.match(html, /Live lookup — the first full scan is still running/, 'scan status is separate from the verdict');
});
