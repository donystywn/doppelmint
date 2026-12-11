// Single-mint verification against the canonical registry, the watchlist,
// and the latest scan. Deterministic; every verdict carries its reasons.
import { classify } from './detect.mjs';

export const isMint = s => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(String(s || '').trim());

export function verifyMint(mint, { watchlist, registryTokens, findings = [], token = null, info = null, canonicalInfos = {} }) {
  mint = String(mint || '').trim();
  if (!isMint(mint)) return { mint, verdict: 'INVALID', reasons: ['not a base58 Solana address (32-44 chars)'] };
  const brand = watchlist.find(w => w.mint === mint);
  if (brand) return { mint, verdict: 'CANONICAL', brand: brand.brand, symbol: brand.symbol,
    reasons: [`this is the canonical ${brand.brand} mint in CoinGecko's Solana registry`] };
  const hit = findings.find(f => f.mint === mint);
  if (hit) return { mint, verdict: hit.verdict, brand: hit.brand, canonical_mint: hit.canonical_mint,
    name: hit.name, symbol: hit.symbol, doppelmint_score: hit.doppelmint_score,
    reasons: hit.evidence, finding: hit };
  const registered = new Map(registryTokens.map(t => [t.address, t]));
  const reg = registered.get(mint);
  if (reg) return { mint, verdict: 'REGISTERED', name: reg.name, symbol: reg.symbol,
    reasons: [`listed in CoinGecko's Solana registry as "${reg.name}" (${reg.symbol})`,
      'not a watchlist canonical mint, and no impersonation of a watchlist brand was detected'] };
  if (token) {
    let best = null;
    for (const b of watchlist) {
      const c = classify(b, { ...token, address: mint }, info, canonicalInfos[b.mint] || null, new Set(registered.keys()));
      if (!best || c.score > best.c.score) best = { b, c };
    }
    if (best && (best.c.verdict === 'IMPOSTOR' || best.c.verdict === 'LOOKALIKE'))
      return { mint, verdict: best.c.verdict, brand: best.b.brand, canonical_mint: best.b.mint,
        name: token.name, symbol: token.symbol, doppelmint_score: best.c.score, reasons: best.c.evidence };
    return { mint, verdict: 'UNKNOWN', name: token.name, symbol: token.symbol,
      reasons: ['absent from CoinGecko\'s Solana registry', 'does not match any watchlist brand by name or symbol',
        'unknown is not safe: DoppelMint only rules on impersonation of its watchlist'] };
  }
  return { mint, verdict: 'UNKNOWN',
    reasons: ['absent from CoinGecko\'s Solana registry and from the latest scan',
      'no token data available in this mode to test it against the watchlist',
      'unknown is not safe: DoppelMint only rules on impersonation of its watchlist'] };
}
