import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script, runInNewContext } from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);

test('bundled chart library and app compile', () => {
  assert.ok(scripts.length >= 2);
  for (const source of scripts) new Script(source);
});

// Exercise the standalone app directly without loading a DOM or copying its logic.
const app = scripts.find(s => s.includes('function parseCSV('));
function section(start, end) {
  const i = app.indexOf(start), j = app.indexOf(end, i);
  assert.ok(i >= 0 && j > i, 'Could not locate ' + start);
  return app.slice(i, j);
}
const { parseCSV, resample, demoData } = runInNewContext([
  section('function fields(', '/* ---------- Indicators'),
  section('const periods =', 'async function inspectFile('),
  '({parseCSV, resample, demoData})'
].join('\n'));

const group = {sym: 'TEST', tf: 'M1'};
const csv = `symbol,timeframe,broker_time,open,high,low,close,tick_volume,real_volume,spread_points
"TEST",M1,2024.01.02 10:00:00,10,12,9,11,30,1,2
"TEST",M1,2024.01.02 10:01:00,11,13,8,12,40,2,3
"TEST",M1,2024.01.02 10:05:00,12,15,12,14,20,1,2`;

test('M1 to M5 preserves OHLC, volumes and the next bucket', () => {
  const input = parseCSV(csv, group, {invalid: 0});
  const bars = resample(input, 300);
  assert.equal(bars.length, 2);
  assert.deepEqual({...bars[0]}, {
    time: Date.UTC(2024, 0, 2, 10) / 1000, open: 10, high: 13, low: 8,
    close: 12, volume: 70, real_volume: 3
  });
  assert.equal(bars[1].time - bars[0].time, 300);
  assert.equal(input[0].high, 12);
});

test('rejects mixed feeds and skips invalid candles', () => {
  assert.throws(() => parseCSV(csv.replace('TEST', 'OTHER'), group, {}), /Mixed symbols/);
  const stats = {invalid: 0};
  assert.equal(parseCSV(csv.replace('10,12,9', '10,8,9'), group, stats).length, 2);
  assert.equal(stats.invalid, 1);
});

test('demo candles are ordered and usable for replay', () => {
  const bars = demoData();
  assert.ok(bars.length > 100);
  assert.ok(bars.every((b, i) => (!i || b.time > bars[i - 1].time)
    && b.low <= Math.min(b.open, b.close) && b.high >= Math.max(b.open, b.close)));
});
