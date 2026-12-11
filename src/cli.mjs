#!/usr/bin/env node
// DoppelMint CLI: scan the watchlist against CoinGecko onchain data.
// With COINGECKO_API_KEY set it fetches live (spaced, cached); without a key
// it replays timestamped cached real responses. It never invents data.
import { readFileSync, writeFileSync, appendFileSync, mkdirSync, existsSync } from 'node:fs';
import { cgGet } from './client.mjs';
import { classify } from './detect.mjs';
import { evidenceMarkdown } from './evidence.mjs';
import { diffFindings } from './watch.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const watchlist = JSON.parse(readFileSync(ROOT + 'src/watchlist.json', 'utf8'));
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const readJson = p => existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null;
const PAGES = [1, 2];

async function tokenInfo(mint) {
  const cacheFile = ROOT + `cache/info-${mint}.json`;
  const cached = readJson(cacheFile);
  if (!process.env.COINGECKO_API_KEY) return cached;
  try { return await cgGet(`/onchain/networks/solana/tokens/${mint}/info`, { cacheFile }); }
  catch { return cached; }
}
const infoAttrs = r => r?.data?.data?.attributes || null;

export async function scan({ quiet = false } = {}) {
  const reg = await cgGet('/token_lists/solana/all.json', { cacheFile: ROOT + 'cache/registry-solana.json' });
  const tokens = reg.data.tokens || [];
  const registered = new Set(tokens.map(t => t.address));
  const regBy = new Map(tokens.map(t => [t.address, t]));
  const logoHashes = readJson(ROOT + 'cache/logo-hashes.json') || {};

  // Pass 1: collect candidate tokens + pools per brand from search pages.
  const candidates = new Map(); // brand|mint -> {brand, token, pools, sources}
  for (const brand of watchlist) {
    for (const q of brand.queries) for (const page of PAGES) {
      const path = `/onchain/search/pools?query=${encodeURIComponent(q)}&network=solana&include=base_token,quote_token&page=${page}`;
      let res;
      const paged = ROOT + `cache/search-${slug(q)}-p${page}.json`;
      try { res = await cgGet(path, { cacheFile: existsSync(paged) || page > 1 ? paged : ROOT + `cache/search-${slug(q)}.json` }); }
      catch (e) { console.error(`skip ${q} p${page}: ${e.message}`); continue; }
      const toks = new Map((res.data.included || []).map(x => [x.attributes.address, x.attributes]));
      for (const p of res.data.data || []) {
        for (const k of ['base_token', 'quote_token']) {
          const mint = p.relationships[k].data.id.replace('solana_', '');
          const t = toks.get(mint); if (!t || mint === brand.mint) continue;
          const pre = classify(brand, t, null, null, registered);
          if (pre.verdict !== 'IMPOSTOR' && pre.verdict !== 'LOOKALIKE') continue;
          const key = brand.brand + '|' + mint;
          const c = candidates.get(key) || { brand, token: t, pools: new Map(), sources: new Map(), lanes: new Set() };
          c.lanes.add('search');
          c.pools.set(p.attributes.address, { name: p.attributes.name, address: p.attributes.address,
            dex: p.relationships.dex.data.id, reserve_in_usd: Number(p.attributes.reserve_in_usd),
            volume_h24_usd: Number(p.attributes.volume_usd?.h24), created_at: p.attributes.pool_created_at,
            transactions_h24: p.attributes.transactions?.h24 });
          c.sources.set(path, { endpoint: path, fetched_at: res.fetched_at });
          candidates.set(key, c);
        }
      }
    }
  }

  // Lane 2: brand-new pools. Impostors are usually born minutes before they
  // are marketed, so every fresh pool token is tested against every brand.
  const newPoolPages = Number(process.env.DOPPELMINT_NEW_POOL_PAGES || 10);
  let newPoolsSeen = 0;
  for (let page = 1; page <= newPoolPages; page++) {
    const path = `/onchain/networks/solana/new_pools?include=base_token,quote_token&page=${page}`;
    let res;
    try { res = await cgGet(path, { cacheFile: ROOT + `cache/new-pools-p${page}.json` }); }
    catch { break; } // no key and no cache for this page: lane simply absent
    if (res.status && res.status !== 200) break;
    const toks = new Map((res.data.included || []).filter(x => x.type === 'token')
      .map(x => [x.attributes.address, x.attributes]));
    for (const p of res.data.data || []) {
      newPoolsSeen++;
      for (const k of ['base_token', 'quote_token']) {
        const mint = p.relationships[k].data.id.replace('solana_', '');
        const t = toks.get(mint); if (!t) continue;
        for (const brand of watchlist) {
          if (mint === brand.mint) continue;
          const pre = classify(brand, t, null, null, registered);
          if (pre.verdict !== 'IMPOSTOR' && pre.verdict !== 'LOOKALIKE') continue;
          const key = brand.brand + '|' + mint;
          const c = candidates.get(key) || { brand, token: t, pools: new Map(), sources: new Map(), lanes: new Set() };
          c.lanes.add('new_pools');
          c.pools.set(p.attributes.address, { name: p.attributes.name, address: p.attributes.address,
            dex: p.relationships.dex.data.id, reserve_in_usd: Number(p.attributes.reserve_in_usd),
            volume_h24_usd: Number(p.attributes.volume_usd?.h24), created_at: p.attributes.pool_created_at,
            transactions_h24: p.attributes.transactions?.h24 });
          c.sources.set(path, { endpoint: path, fetched_at: res.fetched_at });
          candidates.set(key, c);
        }
      }
    }
  }

  // Pass 2: enrich with token info (canonical + candidate) and re-classify.
  const canonicalInfos = {};
  for (const b of watchlist) canonicalInfos[b.mint] = infoAttrs(await tokenInfo(b.mint));
  const findings = [];
  for (const { brand, token, pools, sources, lanes } of candidates.values()) {
    const infoRes = await tokenInfo(token.address);
    const info = infoAttrs(infoRes);
    const c = classify(brand, token, info, canonicalInfos[brand.mint], registered);
    if (c.verdict !== 'IMPOSTOR' && c.verdict !== 'LOOKALIKE') continue;
    const src = [...sources.values()];
    if (infoRes) src.push({ endpoint: `/onchain/networks/solana/tokens/${token.address}/info`, fetched_at: infoRes.fetched_at });
    const top = readJson(ROOT + `cache/top-${token.address}.json`);
    findings.push({ brand: brand.brand, brand_symbol: brand.symbol, canonical_mint: brand.mint,
      canonical_logo: regBy.get(brand.mint)?.logoURI || canonicalInfos[brand.mint]?.image_url || null,
      verdict: c.verdict, doppelmint_score: c.score, name: token.name, symbol: token.symbol, mint: token.address,
      evidence: c.evidence, discovered_via: [...lanes], pools: [...pools.values()].sort((a, b) => (b.volume_h24_usd || 0) - (a.volume_h24_usd || 0)),
      logo: logoHashes[token.address] || null,
      top_holders: top?.data?.data?.attributes?.holders || top?.data?.data || null,
      token_info: info ? { gt_score: info.gt_score, gt_verified: info.gt_verified,
        coingecko_coin_id: info.coingecko_coin_id, image_url: info.image_url, websites: info.websites,
        twitter_handle: info.twitter_handle, telegram_handle: info.telegram_handle, holders: info.holders,
        mint_authority: info.mint_authority, freeze_authority: info.freeze_authority } : null,
      sources: src });
  }
  findings.sort((a, b) => b.doppelmint_score - a.doppelmint_score ||
    (b.pools[0]?.volume_h24_usd || 0) - (a.pools[0]?.volume_h24_usd || 0));
  const report = { tool: 'DoppelMint', generated_at: new Date().toISOString(),
    mode: process.env.COINGECKO_API_KEY ? 'live' : 'cached real CoinGecko responses (timestamped)',
    data: "CoinGecko API (canonical Solana token list + onchain search/info). Classifications and scores are DoppelMint's own.",
    registry: { tokens: tokens.length, fetched_at: reg.fetched_at, list_timestamp: reg.data.timestamp },
    watchlist: watchlist.map(w => ({ brand: w.brand, symbol: w.symbol, mint: w.mint, logo: regBy.get(w.mint)?.logoURI || null,
      findings: findings.filter(f => f.brand === w.brand).length })),
    new_pools_seen: newPoolsSeen, findings };
  mkdirSync(ROOT + 'state/evidence', { recursive: true });
  writeFileSync(ROOT + 'state/scan.json', JSON.stringify(report, null, 1));
  for (const f of findings) {
    writeFileSync(ROOT + `state/evidence/${f.mint}.md`, evidenceMarkdown(f, report));
    writeFileSync(ROOT + `state/evidence/${f.mint}.json`, JSON.stringify({ generated_at: report.generated_at, registry: report.registry, finding: f }, null, 1));
  }
  writeFileSync(ROOT + 'state/evidence.md', findings.map(f => evidenceMarkdown(f, report)).join('\n---\n\n'));
  console.log(`Registry ${tokens.length} tokens, ${watchlist.length} brands. ${findings.length} findings (${findings.filter(f => f.verdict === 'IMPOSTOR').length} IMPOSTOR, ${findings.filter(f => f.verdict === 'LOOKALIKE').length} LOOKALIKE).`);
  if (!quiet) for (const f of findings) console.log(`${f.verdict} ${f.doppelmint_score} ${f.brand} <- "${f.name}" (${f.symbol}) ${f.mint} vol24=$${Math.round(f.pools[0]?.volume_h24_usd || 0)}`);
  console.log('Wrote state/scan.json + state/evidence/<mint>.{md,json}');
  return report;
}

// Autonomous watch loop: rescan, diff against the previous state, alert only
// on new impostors/lookalikes or meaningful trader/volume jumps, and append
// every cycle (including quiet ones) to state/watch-history.jsonl.
export async function watchCycle() {
  const previous = readJson(ROOT + 'state/scan.json');
  const report = await scan({ quiet: true });
  const { alerts, disappeared } = previous
    ? diffFindings(previous.findings, report.findings) : { alerts: [], disappeared: [] };
  const cycle = { at: new Date().toISOString(), baseline: !previous,
    previous_scan_at: previous?.generated_at || null, scan_at: report.generated_at,
    mode: report.mode, findings: report.findings.length,
    impostors: report.findings.filter(f => f.verdict === 'IMPOSTOR').length,
    new_pools_seen: report.new_pools_seen, alerts, disappeared_count: disappeared.length };
  mkdirSync(ROOT + 'state', { recursive: true });
  appendFileSync(ROOT + 'state/watch-history.jsonl', JSON.stringify(cycle) + '\n');
  writeFileSync(ROOT + 'state/alerts.json', JSON.stringify(cycle, null, 1));
  console.log(`[${cycle.at}] ${cycle.findings} findings, ${cycle.new_pools_seen} new pools swept, ` +
    (cycle.baseline ? 'baseline recorded' : `${alerts.length} alert(s), ${disappeared.length} no longer visible`));
  for (const a of alerts)
    console.log(`  ALERT ${a.type} ${a.brand} <- "${a.name}" (${a.symbol}) ${a.mint} traders=${a.unique_traders_h24} vol24=$${a.volume_h24_usd} via=${a.discovered_via.join('+')}`);
  return cycle;
}

async function watch(args) {
  const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? Number(args[i + 1]) : d; };
  const cycles = opt('--cycles', args.includes('--once') ? 1 : Infinity);
  const interval = opt('--interval', 900);
  for (let i = 0; i < cycles; i++) {
    await watchCycle();
    if (i + 1 < cycles) await new Promise(r => setTimeout(r, interval * 1000));
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const cmd = process.argv[2] || 'scan';
  try {
    if (cmd === 'scan') await scan();
    else if (cmd === 'watch') await watch(process.argv.slice(3));
    else { console.error(`Unknown command ${cmd}. Try: scan | watch [--once] [--cycles N] [--interval SECONDS]`); process.exit(1); }
  } catch (e) {
    console.error(String(e.message || e));
    if (!process.env.COINGECKO_API_KEY)
      console.error('Set COINGECKO_API_KEY first (see .env.example). The repo ships no key and no cached CoinGecko data.');
    process.exit(1);
  }
}
