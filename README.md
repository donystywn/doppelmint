# DoppelMint

**Who is impersonating your token right now?**

Anyone can mint a Solana token called "USDC", "BONK" or "Render" in a minute,
copy the logo and socials, seed a pool with a billion-dollar *displayed*
reserve, and wait for someone searching the name on a DEX. Risk scanners grade
a token you already suspect. DoppelMint is the other direction: an autonomous
agent that holds CoinGecko's canonical Solana registry in one hand and live
CoinGecko onchain pools in the other, and hunts every mint impersonating the
brands it watches — with hard evidence, not a vibe score.

Built for **Long Tail**, the CoinGecko API x Superteam hackathon on Solana
(AI Agents track), December 2026.

![DoppelMint impostor feed](screenshots/ui-impostors.png)
![Verify a mint: live Fartcoin impostor](screenshots/ui-verify.png)
![Watch loop latest cycle](screenshots/ui-watch.png)

## What it found on its first real scans (11-12 Dec 2026)

19 brands watched, **52 exact impostors** (identical name and symbol, wrong
mint) and **104 lookalikes** to review, from real CoinGecko data:

- A **Fartcoin** impostor minted 10 Dec with **239 unique traders and $22,323
  reported volume in 24h** — people are actually trading the fake. A second
  one had 155 traders. Both: no CoinGecko coin id, not GT verified, top 10
  holders 100% of supply.
- **dogwifhat / Melania Meme / MEW impostors copying the canonical X handle
  or website**, created days or hours earlier.
- **35 spoofed reserve displays**: e.g. a fake "Render" pool showing a
  **$1.7 billion reserve with 2 unique traders**, and a family of
  USDC-BSC / USDC-TRC20 / USDT-TON mints showing hundreds of millions.
  DoppelMint flags the display as untrustworthy instead of repeating it.
- Tokens whose **name embeds the canonical mint address itself** to win DEX
  searches for the real mint.

- The **watch loop** then keeps going on its own. In two real cycles on
  11 Dec 2026 (18:10 and 18:17 UTC, 200 brand-new pools swept each time) it
  first alerted on three new lookalikes — including a unicode-confusable
  "USD𝙲" caught in a minutes-old pool — and then correctly stayed
  quiet when nothing meaningful changed. No alert is ever invented.

Every finding carries the flagged mint, the canonical mint, the evidence list,
pool activity, holder concentration, and the exact CoinGecko endpoints with
fetch timestamps. One click exports an evidence bundle (Markdown + JSON) a
team can send to a DEX, aggregator or community mods.

## Run it

Node 20+, zero dependencies, no build step.

```bash
cp .env.example .env   # put YOUR CoinGecko key in .env (never commit it)
set -a; . ./.env; set +a
npm run scan     # scan 19 brands + 200 brand-new pools, write local state/
npm start        # http://localhost:4173  (feed, verify-a-mint, evidence)
npm run watch -- --interval 900   # autonomous loop: rescan, diff, alert only on change
npm test         # 23 deterministic tests (synthetic fixtures, labelled as such)
```

**Bring your own key.** This repository deliberately contains no API key, no
cached CoinGecko responses and no machine-readable scan dataset: CoinGecko's
terms do not include redistribution, and selected or reformatted fields are
not automatically exempt. `cache/` and `state/` are private, git-ignored and
regenerated locally from your own key; without a key the app can only replay
a cache you generated yourself, and it labels that mode with timestamps. It
never invents data. The hosted demo runs the same code server-side with the
key in a server environment variable, fixed product queries only (never a
generic API proxy), a private cache refreshed within 24 hours, and CoinGecko
attribution on every screen. On a fresh deploy with an empty filesystem the
server runs the first watch cycle itself in the background (`/api/health`
reports progress) and rescans every 6 hours, so `railway.json` or
`render.yaml` plus one `COINGECKO_API_KEY` variable is the whole deploy.


Optional logo comparison (perceptual dHash, needs Pillow):
`python3 tools/logo_phash.py && npm run scan`.

Edit `src/watchlist.json` to watch your own brand: name, symbol, canonical
mint, search queries. Canonical mints are pinned per brand because symbols are
not unique in the registry (591 symbols are shared; "USDC" is also a meme).

## How Coingecko API is used

The product is impossible without both halves of CoinGecko:

| Endpoint | Role |
|---|---|
| `/token_lists/solana/all.json` | The source of truth: 6,913 canonical Solana tokens and mints |
| `/onchain/search/pools?network=solana` | Live pools answering to each brand name/symbol (pages 1-2) |
| `/onchain/networks/solana/tokens/{mint}/info` | Coin id, GT verified/score, logo, websites, X/Telegram, holders, mint/freeze authority |
| `/onchain/networks/solana/tokens/{mint}/top_holders` | Holder concentration for active impostors (Analyst) |
| `/onchain/networks/solana/new_pools` | 200 brand-new pools per scan: impostors caught minutes after birth |
| `/onchain/pools/megafilter` | Verified in development (Analyst) |

Detection is deterministic and layered: mint mismatch first (a hard fact),
then normalized name/symbol identity (unicode confusables, leetspeak, affixes
like `-BSC`, `2.0`, `official`), registry absence, missing coin id, copied
socials/websites, holder concentration, and a reserve-vs-activity spoof check.
A mint CoinGecko itself lists separately (JupSOL, bridged assets) is **not**
flagged unless it copies name *and* symbol. Verdicts and the 0-100 score are
DoppelMint's own, not CoinGecko fields. Data by [CoinGecko API](https://www.coingecko.com/en/api) — Powered by
CoinGecko. On-chain data powered by [GeckoTerminal](https://www.geckoterminal.com).
Attribution appears in the UI, the evidence bundles and here. The API key lives only in a server-side environment
variable and is never sent to the browser, logged, or committed.

## How Solana is used

Everything is Solana onchain data: mints, Raydium CLMM / pump.fun / PumpSwap /
letsbonk pools, pool creation times, unique traders, mint and freeze
authority, holder distribution. No wallet, no signing, no trading — the agent
reads the chain through CoinGecko and acts by monitoring, classifying and
producing evidence a human team can file.

## Honest limits

- Search pages 1-2 per brand, so deep long-tail impostors with no pool
  visibility are missed; counts are a floor, not a census.
- "Unknown" in verify mode means *not in the registry and not impersonating a
  watchlist brand* — never "safe".
- Reported reserves/volumes are venue display data; spoofed ones are labelled.
- Logo dHash is optional and was not part of the demo scan (image CDN was
  unreachable from the build VM); no stolen-logo claim is made without it.
- Watch alerts use boring thresholds (+20 traders or +50%, +$5,000 and +50%
  volume) so display jitter never wakes a human; search-page churn can make
  a marginal lookalike appear or disappear between cycles, which the history
  records instead of hiding.
