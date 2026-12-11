import test from 'node:test'; import assert from 'node:assert';
import { verifyMint, isMint } from '../src/verify.mjs';
import { reserveWarning, evidenceMarkdown } from '../src/evidence.mjs';
import { classify, normalize } from '../src/detect.mjs';

const CANON='DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const FAKE='BonkUg9t46HnxF4erZzmnB4Ae6oEcDS4V66zqUoUhwWY';
const REG='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const ctx={watchlist:[{brand:'Bonk',symbol:'Bonk',mint:CANON}],
 registryTokens:[{address:CANON,name:'Bonk',symbol:'Bonk'},{address:REG,name:'USD Coin',symbol:'USDC'}],
 findings:[{mint:FAKE,verdict:'IMPOSTOR',brand:'Bonk',canonical_mint:CANON,name:'Bonk',symbol:'Bonk',doppelmint_score:90,evidence:['mint mismatch']}]};

test('canonical mint',()=>assert.equal(verifyMint(CANON,ctx).verdict,'CANONICAL'));
test('scan impostor',()=>{const r=verifyMint(FAKE,ctx);assert.equal(r.verdict,'IMPOSTOR');assert.equal(r.canonical_mint,CANON)});
test('registered other',()=>assert.equal(verifyMint(REG,ctx).verdict,'REGISTERED'));
test('unknown says not safe',()=>{const r=verifyMint('11111111111111111111111111111111',ctx);
 assert.equal(r.verdict,'UNKNOWN');assert.match(r.reasons.join(' '),/not safe/)});
test('invalid',()=>assert.equal(verifyMint('hello',ctx).verdict,'INVALID'));
test('isMint',()=>{assert.ok(isMint(CANON));assert.ok(!isMint('0OIl'))});
test('live token data impostor',()=>assert.equal(
 verifyMint(FAKE,{...ctx,findings:[],token:{name:'Bonk',symbol:'BONK'}}).verdict,'IMPOSTOR'));
test('dollar symbol normalizes',()=>assert.equal(normalize('$WIF'),normalize('WIF')));
test('name embedding canonical mint scores',()=>{
 const c=classify({brand:'Jito',symbol:'JTO',mint:CANON},
  {name:`JITO / ${CANON}`,symbol:'JTO',address:FAKE},null,null,new Set([CANON]));
 assert.match(c.evidence.join(' '),/embeds the canonical mint/)});
test('registered ecosystem token not flagged',()=>assert.equal(
 classify({brand:'Jupiter',symbol:'JUP',mint:CANON},{name:'Jupiter Staked SOL',symbol:'JupSOL',address:REG},
  null,null,new Set([CANON,REG])).verdict,'UNRELATED'));
test('reserve spoof warning',()=>{
 assert.ok(reserveWarning({reserve_in_usd:1.7e9,volume_h24_usd:150000,transactions_h24:{unique_traders:2}}));
 assert.equal(reserveWarning({reserve_in_usd:1311,volume_h24_usd:22323,transactions_h24:{unique_traders:239}}),null);
 assert.equal(reserveWarning({reserve_in_usd:5e7,volume_h24_usd:4e6,transactions_h24:{unique_traders:9000}}),null)});
test('evidence markdown carries both mints and attribution',()=>{
 const md=evidenceMarkdown({verdict:'IMPOSTOR',name:'Bonk',symbol:'Bonk',brand:'Bonk',doppelmint_score:90,
  mint:FAKE,canonical_mint:CANON,evidence:['mint mismatch'],pools:[],sources:[],token_info:null,logo:null},
  {generated_at:'2026-12-12T00:00:00Z',registry:{tokens:6913,list_timestamp:'x'}});
 assert.match(md,new RegExp(FAKE));assert.match(md,new RegExp(CANON));assert.match(md,/CoinGecko/)});
