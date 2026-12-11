// DoppelMint deterministic impersonation detection.
// Classifications and scores here are DoppelMint's own, not CoinGecko fields.

const CONFUSABLES = { '0':'o','1':'l','3':'e','4':'a','5':'s','7':'t','@':'a','$':'s','а':'a','е':'e','о':'o','р':'p','с':'c','х':'x','у':'y','і':'i','ѕ':'s','һ':'h','ⅼ':'l','ο':'o','α':'a','е':'e' };

export function normalize(s='') {
  return [...String(s).replace(/^\$+/,'').normalize('NFKD').toLowerCase()]
    .map(c => CONFUSABLES[c] ?? c).join('')
    .replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'');
}

export function editDistance(a,b) {
  const d = Array.from({length:a.length+1},(_,i)=>[i,...Array(b.length).fill(0)]);
  for (let j=0;j<=b.length;j++) d[0][j]=j;
  for (let i=1;i<=a.length;i++) for (let j=1;j<=b.length;j++)
    d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1]===b[j-1]?0:1));
  return d[a.length][b.length];
}

const AFFIX = /(official|real|true|original|v2|2|ai|sol|erc20|bsc|bep20|trc20|ton|coin|token)$/;

// brand: {brand, symbol, mint}; token: {name, symbol, address}
// info / canonicalInfo: CoinGecko token-info attributes, optional.
export function classify(brand, token, info=null, canonicalInfo=null, registeredMints=new Set()) {
  if (token.address === brand.mint)
    return { verdict:'CANONICAL', score:0, evidence:['mint matches the canonical CoinGecko registry entry'] };
  const evidence = [], nName=normalize(token.name), bName=normalize(brand.brand);
  const nSym=normalize(token.symbol), bSym=normalize(brand.symbol);
  let score = 0;
  const nameExact = nName===bName && nName.length>0;
  const symExact = nSym===bSym && nSym.length>0;
  if (nameExact) { score+=40; evidence.push(`name is identical after normalization ("${token.name}")`); }
  else if (nName && editDistance(nName,bName)<=Math.max(1,Math.floor(bName.length/6))) {
    score+=22; evidence.push(`name is a near-miss of the brand (edit distance ${editDistance(nName,bName)})`);
  } else if (nName.startsWith(bName) || bName.startsWith(nName)) {
    score+=14; evidence.push('name contains the full brand name as a prefix');
  }
  if (symExact) { score+=30; evidence.push(`symbol is identical ("${token.symbol}")`); }
  else if (nSym.startsWith(bSym) && AFFIX.test(String(token.symbol).toLowerCase().replace(/[^a-z0-9]/g,'').slice(bSym.length))) {
    score+=18; evidence.push(`symbol is the brand symbol plus an affix ("${token.symbol}")`);
  } else if (nSym && editDistance(nSym,bSym)===1) {
    score+=12; evidence.push('symbol is one edit from the brand symbol');
  }
  if (String(token.name).includes(brand.mint)) { score+=20; evidence.push('token name embeds the canonical mint address itself'); }
  if (score===0) return { verdict:'UNRELATED', score:0, evidence:[] };
  evidence.unshift(`mint mismatch: ${token.address} is not the canonical ${brand.mint}`);
  if (registeredMints.size && !registeredMints.has(token.address)) {
    score+=8; evidence.push('mint is absent from CoinGecko\'s Solana registry');
  }
  if (info) {
    if (info.coingecko_coin_id == null) { score+=5; evidence.push('no CoinGecko coin id'); }
    if (info.gt_verified === false) evidence.push('not GT verified');
    const same = (a,b)=>a && b && String(a).toLowerCase()===String(b).toLowerCase();
    if (canonicalInfo) {
      if (same(info.twitter_handle, canonicalInfo.twitter_handle)) { score+=15; evidence.push('copies the canonical X handle'); }
      if ((info.websites||[]).some(w=>(canonicalInfo.websites||[]).includes(w))) { score+=15; evidence.push('copies a canonical website'); }
      if (same(info.telegram_handle, canonicalInfo.telegram_handle)) { score+=10; evidence.push('copies the canonical Telegram handle'); }
    }
    const top10 = Number(info.holders?.distribution_percentage?.top_10);
    if (Number.isFinite(top10) && top10>=95) { score+=7; evidence.push(`top 10 holders control ${top10}% of supply`); }
  }
  score = Math.min(100, score);
  // A different mint that CoinGecko itself lists (JupSOL, bridged assets,
  // ecosystem tokens) is not an impostor unless it copies name AND symbol.
  if (registeredMints.has(token.address) && !(nameExact && symExact))
    return { verdict:'UNRELATED', score:0, evidence:['separately listed in the CoinGecko registry'] };
  const verdict = (nameExact && symExact) || score>=65 ? 'IMPOSTOR' : score>=25 ? 'LOOKALIKE' : 'UNRELATED';
  return { verdict, score, evidence };
}
