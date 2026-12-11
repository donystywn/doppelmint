// Evidence bundle rendering. Verdicts/scores are DoppelMint's own;
// market data is provided by CoinGecko and timestamped at fetch time.
export const money = n => Number.isFinite(n) ? '$' + Math.round(n).toLocaleString('en-US') : 'n/a';

export function reserveWarning(pool) {
  if (!pool) return null;
  const r = pool.reserve_in_usd, v = pool.volume_h24_usd, t = pool.transactions_h24?.unique_traders;
  if (r >= 1_000_000 && ((Number.isFinite(v) && v < r * 0.0001) || (Number.isFinite(t) && t <= 5)))
    return `Displayed reserve (${money(r)}) is wildly out of line with 24h activity (${money(v)} volume, ${t ?? 'n/a'} unique traders). Treat the reserve figure as untrustworthy display data, not real liquidity.`;
  return null;
}

export function evidenceMarkdown(f, report) {
  const lines = [
    `# DoppelMint evidence — ${f.verdict}: "${f.name}" (${f.symbol}) vs ${f.brand}`, '',
    `Generated ${report.generated_at}. Data provided by CoinGecko (https://www.coingecko.com/en/api).`,
    `Verdict and score (${f.doppelmint_score}/100) are computed by DoppelMint, not CoinGecko fields.`, '',
    `## The mints`, '',
    `- Flagged mint: \`${f.mint}\``,
    `- Canonical ${f.brand} mint (CoinGecko Solana registry): \`${f.canonical_mint}\``, '',
    `## Why it was flagged`, '',
    ...f.evidence.map(e => `- ${e}`), '',
  ];
  if (f.logo) lines.push(`## Logo comparison`, '', `- ${f.logo.summary}`, `- Canonical image: ${f.logo.canonical_url}`, `- Flagged image: ${f.logo.flagged_url}`, '');
  if (f.token_info) {
    const i = f.token_info;
    lines.push(`## Token info (CoinGecko onchain)`, '',
      `- CoinGecko coin id: ${i.coingecko_coin_id ?? 'none'}; GT verified: ${i.gt_verified}; GT score: ${i.gt_score?.toFixed?.(1) ?? i.gt_score ?? 'n/a'}`,
      `- Holders: ${i.holders?.count ?? 'n/a'}; top 10 share: ${i.holders?.distribution_percentage?.top_10 ?? 'n/a'}%`,
      `- Mint authority: ${i.mint_authority ?? 'none'}; freeze authority: ${i.freeze_authority ?? 'none'}`,
      `- Websites: ${(i.websites||[]).join(', ') || 'none'}; X: ${i.twitter_handle ?? 'none'}`, '');
  }
  lines.push(`## Pools seen`, '');
  for (const p of f.pools) {
    lines.push(`- ${p.name} on ${p.dex} (\`${p.address}\`), created ${p.created_at}, displayed reserve ${money(p.reserve_in_usd)}, 24h volume ${money(p.volume_h24_usd)}, 24h unique traders ${p.transactions_h24?.unique_traders ?? 'n/a'}`);
    const w = reserveWarning(p); if (w) lines.push(`  - WARNING: ${w}`);
  }
  lines.push('', `## Sources`, '',
    `- Canonical registry: CoinGecko Solana token list, ${report.registry.tokens} tokens, list timestamp ${report.registry.list_timestamp}`,
    ...f.sources.map(s => `- \`${s.endpoint}\` fetched ${s.fetched_at}`), '',
    `Requested action: review this mint for impersonation of ${f.brand}. DoppelMint flags evidence; final judgement stays with the venue.`, '');
  return lines.join('\n');
}
