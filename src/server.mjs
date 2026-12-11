#!/usr/bin/env node
// DoppelMint local server: static UI + scan/verify/evidence APIs.
// The CoinGecko key (if set) stays server-side in COINGECKO_API_KEY and is
// never sent to the browser. Without a key it serves the timestamped
// cached scan produced by `npm run scan`.
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { verifyMint, isMint } from './verify.mjs';
import { evidenceMarkdown } from './evidence.mjs';
import { cgGet } from './client.mjs';
import { watchCycle } from './cli.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '0.0.0.0';
// Hosted deploys start with an empty, ephemeral filesystem: no cache/, no
// state/. With a key the server therefore runs a watch cycle itself when the
// scan is missing or stale, in the background, so the demo is never a dead
// 503 and the private cache is always refreshed well within 24 hours.
const REFRESH_MS = Number(process.env.DOPPELMINT_REFRESH_HOURS || 6) * 3600_000;
let scanning = false, scanError = null, lastAttempt = 0;
async function refreshIfNeeded() {
  if (scanning || !process.env.COINGECKO_API_KEY) return;
  const report = existsSync(ROOT + 'state/scan.json')
    ? JSON.parse(readFileSync(ROOT + 'state/scan.json', 'utf8')) : null;
  if (report && Date.now() - Date.parse(report.generated_at) < REFRESH_MS) return;
  if (Date.now() - lastAttempt < 5 * 60_000) return; // failed scan: back off, never hammer CoinGecko
  scanning = true; lastAttempt = Date.now();
  try { await watchCycle(); scanError = null; }
  catch (e) { scanError = String(e.message || e); console.error(`background scan failed: ${scanError}`); }
  finally { scanning = false; }
}
const readJson = p => existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null;
const watchlist = JSON.parse(readFileSync(ROOT + 'src/watchlist.json', 'utf8'));
const send = (res, code, type, body, extra = {}) =>
  { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', ...extra }); res.end(body); };
const json = (res, code, obj, extra) => send(res, code, 'application/json', JSON.stringify(obj), extra);

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/' || url.pathname === '/index.html')
      return send(res, 200, 'text/html; charset=utf-8', readFileSync(ROOT + 'public/index.html'));
    const report = readJson(ROOT + 'state/scan.json');
    if (url.pathname === '/api/health') return json(res, 200, { ok: true,
      scan_ready: !!report, scanning, scan_error: scanError,
      key: process.env.COINGECKO_API_KEY ? 'server-side' : 'none',
      scan_generated_at: report?.generated_at || null, findings: report?.findings.length ?? null });
    if (!report) return json(res, 503, { error: scanning
      ? 'First live scan is running against CoinGecko (19 brands + 200 new pools). This takes a few minutes; the page retries by itself.'
      : process.env.COINGECKO_API_KEY
        ? `No scan yet${scanError ? ` — last scan failed: ${scanError}` : ''}. Retrying automatically.`
        : 'No scan yet and no COINGECKO_API_KEY set. Set the key server-side, or run: npm run scan',
      scanning });
    if (url.pathname === '/api/scan') return json(res, 200, report);
    if (url.pathname === '/api/alerts') return json(res, 200, readJson(ROOT + 'state/alerts.json') || { alerts: [], baseline: true });
    if (url.pathname === '/api/verify') {
      const mint = (url.searchParams.get('mint') || '').trim();
      const registry = readJson(ROOT + 'cache/registry-solana.json')?.data?.tokens || [];
      let token = null, info = null;
      const cached = readJson(ROOT + `cache/info-${mint}.json`);
      let infoRes = cached;
      if (!infoRes && process.env.COINGECKO_API_KEY && isMint(mint)) {
        infoRes = await cgGet(`/onchain/networks/solana/tokens/${mint}/info`,
          { cacheFile: ROOT + `cache/info-${mint}.json` }).catch(() => null);
      }
      info = infoRes?.data?.data?.attributes || null;
      if (info) token = { name: info.name, symbol: info.symbol, address: mint };
      const canonicalInfos = {};
      for (const w of watchlist)
        canonicalInfos[w.mint] = readJson(ROOT + `cache/info-${w.mint}.json`)?.data?.data?.attributes || null;
      return json(res, 200, { ...verifyMint(mint, { watchlist, registryTokens: registry,
        findings: report.findings, token, info, canonicalInfos }),
        data: 'Data provided by CoinGecko. Verdict computed by DoppelMint.',
        scan_generated_at: report.generated_at });
    }
    const m = url.pathname.match(/^\/api\/evidence\/([1-9A-HJ-NP-Za-km-z]{32,44})\.(md|json)$/);
    if (m) {
      const f = report.findings.find(x => x.mint === m[1]);
      if (!f) return json(res, 404, { error: 'mint not in latest scan' });
      const dl = { 'content-disposition': `attachment; filename="doppelmint-${f.mint}.${m[2]}"` };
      return m[2] === 'md' ? send(res, 200, 'text/markdown; charset=utf-8', evidenceMarkdown(f, report), dl)
        : json(res, 200, { generated_at: report.generated_at, registry: report.registry, finding: f }, dl);
    }
    return json(res, 404, { error: 'not found' });
  } catch (e) { return json(res, 500, { error: String(e.message || e) }); }
}).listen(PORT, HOST, () => {
  console.log(`DoppelMint on http://${HOST}:${PORT}  (key ${process.env.COINGECKO_API_KEY ? 'server-side' : 'none — cached scan mode'})`);
  refreshIfNeeded();
  setInterval(refreshIfNeeded, 5 * 60_000).unref();
});
