// Watch-loop diffing: compare two real scans and alert only on changes a
// human team would act on — a new impostor/lookalike, a verdict upgrade, or
// a meaningful jump in unique traders / reported 24h volume. Thresholds are
// deliberately boring so the loop never cries wolf on display-data jitter.

export const THRESHOLDS = {
  tradersAbs: 20,        // +20 unique traders in 24h, or
  tradersPct: 0.5,       // +50% when the base is at least 10 traders
  tradersBase: 10,
  volumeAbs: 5000,       // +$5,000 reported 24h volume AND
  volumePct: 0.5,        // +50% over the previous scan
};

const key = f => `${f.brand}|${f.mint}`;
export const tradersOf = f =>
  Math.max(0, ...(f.pools || []).map(p => Number(p.transactions_h24?.unique_traders) || 0));
export const volumeOf = f =>
  Math.max(0, ...(f.pools || []).map(p => Number(p.volume_h24_usd) || 0));

function summarize(f) {
  return { brand: f.brand, verdict: f.verdict, name: f.name, symbol: f.symbol,
    mint: f.mint, canonical_mint: f.canonical_mint, doppelmint_score: f.doppelmint_score,
    unique_traders_h24: tradersOf(f), volume_h24_usd: Math.round(volumeOf(f)),
    discovered_via: f.discovered_via || ['search'],
    newest_pool_created_at: (f.pools || []).map(p => p.created_at).filter(Boolean).sort().at(-1) || null };
}

export function diffFindings(previous = [], current = [], t = THRESHOLDS) {
  const prev = new Map(previous.map(f => [key(f), f]));
  const alerts = [];
  for (const f of current) {
    const p = prev.get(key(f));
    if (!p) { alerts.push({ type: 'NEW_' + f.verdict, ...summarize(f) }); continue; }
    if (p.verdict === 'LOOKALIKE' && f.verdict === 'IMPOSTOR')
      alerts.push({ type: 'VERDICT_UPGRADED', from: p.verdict, ...summarize(f) });
    const dt = tradersOf(f) - tradersOf(p), dv = volumeOf(f) - volumeOf(p);
    if (dt >= t.tradersAbs || (tradersOf(p) >= t.tradersBase && dt >= tradersOf(p) * t.tradersPct))
      alerts.push({ type: 'TRADERS_JUMPED', traders_before: tradersOf(p),
        traders_after: tradersOf(f), ...summarize(f) });
    else if (dv >= t.volumeAbs && dv >= Math.max(1, volumeOf(p)) * t.volumePct)
      alerts.push({ type: 'VOLUME_JUMPED', volume_before_usd: Math.round(volumeOf(p)),
        volume_after_usd: Math.round(volumeOf(f)), ...summarize(f) });
  }
  const currentKeys = new Set(current.map(key));
  const disappeared = previous.filter(f => !currentKeys.has(key(f))).map(summarize);
  return { alerts, disappeared };
}
