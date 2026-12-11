// TEST FIXTURES ONLY — synthetic findings that exist solely to exercise the
// diff thresholds. They are never shown in the product or the demo scan.
import test from 'node:test';
import assert from 'node:assert/strict';
import { diffFindings } from '../src/watch.mjs';

const f = (mint, verdict = 'IMPOSTOR', traders = 5, volume = 100) => ({
  brand: 'TestBrand', verdict, name: 'TestBrand', symbol: 'TB', mint,
  canonical_mint: 'CANONICAL', doppelmint_score: 90, discovered_via: ['search'],
  pools: [{ created_at: '2026-12-12T00:00:00Z', volume_h24_usd: volume,
    transactions_h24: { unique_traders: traders } }] });

test('identical scans produce zero alerts', () => {
  const scan = [f('A'), f('B', 'LOOKALIKE')];
  assert.equal(diffFindings(scan, structuredClone(scan)).alerts.length, 0);
});
test('new impostor and new lookalike alert', () => {
  const { alerts } = diffFindings([f('A')], [f('A'), f('C'), f('D', 'LOOKALIKE')]);
  assert.deepEqual(alerts.map(a => a.type), ['NEW_IMPOSTOR', 'NEW_LOOKALIKE']);
});
test('display jitter below thresholds stays quiet', () => {
  assert.equal(diffFindings([f('A', 'IMPOSTOR', 30, 10000)],
    [f('A', 'IMPOSTOR', 38, 12000)]).alerts.length, 0);
});
test('meaningful trader jump alerts', () => {
  const { alerts } = diffFindings([f('A', 'IMPOSTOR', 10, 500)],
    [f('A', 'IMPOSTOR', 60, 900)]);
  assert.equal(alerts[0].type, 'TRADERS_JUMPED');
  assert.equal(alerts[0].traders_after, 60);
});
test('volume jump needs both absolute and percentage', () => {
  assert.equal(diffFindings([f('A', 'IMPOSTOR', 5, 100000)],
    [f('A', 'IMPOSTOR', 6, 106000)]).alerts.length, 0);
  assert.equal(diffFindings([f('A', 'IMPOSTOR', 5, 1000)],
    [f('A', 'IMPOSTOR', 6, 20000)]).alerts[0].type, 'VOLUME_JUMPED');
});
test('verdict upgrade and disappearance are reported separately', () => {
  const { alerts, disappeared } = diffFindings(
    [f('A', 'LOOKALIKE'), f('B')], [f('A', 'IMPOSTOR')]);
  assert.equal(alerts[0].type, 'VERDICT_UPGRADED');
  assert.equal(disappeared.length, 1);
});
