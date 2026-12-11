// CoinGecko Pro API client. The key comes only from the server-side
// COINGECKO_API_KEY environment variable and is never logged or cached.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';

const BASE = 'https://pro-api.coingecko.com/api/v3';
let last = 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function cgGet(path, { cacheFile=null, minGapMs=400, timeoutMs=0 } = {}) {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) {
    if (cacheFile && existsSync(cacheFile)) return JSON.parse(readFileSync(cacheFile,'utf8'));
    throw new Error(`No COINGECKO_API_KEY and no cached response for ${path}`);
  }
  const wait = last + minGapMs - Date.now(); if (wait > 0) await sleep(wait);
  last = Date.now();
  const ctrl = timeoutMs > 0 ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  let res;
  try {
    res = await fetch(BASE + path, { headers: { 'x-cg-pro-api-key': key, accept:'application/json' }, redirect:'error', signal: ctrl?.signal });
  } catch (e) {
    if (timer) clearTimeout(timer);
    throw new Error(e?.name === 'AbortError' ? `CoinGecko request timed out after ${timeoutMs}ms (${path})` : String(e.message || e));
  }
  if (timer) clearTimeout(timer);
  const data = await res.json().catch(() => ({}));
  const out = { fetched_at:new Date().toISOString(), status:res.status, path, data };
  if (cacheFile) { mkdirSync(cacheFile.split('/').slice(0,-1).join('/'), {recursive:true}); writeFileSync(cacheFile, JSON.stringify(out,null,1)); }
  if (res.status === 429) throw new Error('CoinGecko rate limit (429). Stopping.');
  return out;
}
