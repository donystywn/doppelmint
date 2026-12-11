import test from 'node:test'; import assert from 'node:assert';
import { classify, normalize } from '../src/detect.mjs';
const bonk={brand:'Bonk',symbol:'Bonk',mint:'CANON'};
test('canonical',()=>assert.equal(classify(bonk,{name:'Bonk',symbol:'Bonk',address:'CANON'}).verdict,'CANONICAL'));
test('exact impostor',()=>assert.equal(classify(bonk,{name:'Bonk',symbol:'Bonk',address:'FAKE'},null,null,new Set(['CANON'])).verdict,'IMPOSTOR'));
test('affix lookalike',()=>assert.notEqual(classify({brand:'USD Coin',symbol:'USDC',mint:'C'},{name:'USDC-SOL',symbol:'USDC-SOL',address:'F'},null,null,new Set(['C'])).verdict,'UNRELATED'));
test('unrelated',()=>assert.equal(classify(bonk,{name:'Marinade',symbol:'MNDE',address:'X'}).verdict,'UNRELATED'));
test('confusable',()=>assert.equal(normalize('B0nk'),'bonk'));
