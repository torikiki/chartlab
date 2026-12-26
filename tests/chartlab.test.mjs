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

const { nextReplayStop } = runInNewContext([
  section('const periods =', 'async function inspectFile('),
  section('function firstAtOrAfter(', 'function processReplayBar('),
  section('function nextReplayStop(', 'const jumpKey ='),
  '({nextReplayStop})'
].join('\n'));

test('daily stops use broker closes, advance strictly and skip weekends', () => {
  const hour = 3600, friday = Date.UTC(2024,0,5)/1000, monday = friday + 72*hour;
  const rows = [friday+8*hour,friday+13*hour,monday+8*hour].map(time=>({time}));
  const next = (now,times=['14:00','09:00']) => nextReplayStop(rows,hour,now,monday+9*hour,times);
  assert.equal(next(friday+7*hour).time, friday+9*hour);
  assert.equal(next(friday+9*hour).time, friday+14*hour);
  assert.equal(next(friday+14*hour).time, monday+9*hour);
  assert.equal(next(friday+9*hour,['09:00']).time, monday+9*hour);
  assert.equal(next(monday+9*hour), null);
});

test('midnight and minute stops never round forward to a future close', () => {
  const day = Date.UTC(2024,0,5)/1000;
  const rows = [{time:day-900},{time:day},{time:day+900}];
  const next = now => nextReplayStop(rows,900,now,day+1800,['00:00','00:15']);
  assert.equal(next(day-900).time,day);
  assert.equal(next(day).time,day+900);
  assert.equal(next(day).insideBar,false);
  assert.equal(nextReplayStop(rows,900,day,day+1800,['00:10']).insideBar,true);
  assert.equal(nextReplayStop(rows,900,day,day+899,['00:15']),null);
});

test('fast forward processes pending orders and journals exits at the replay step', () => {
  const rows = [0,60,120,180,240,300].map(time=>({time,open:10,high:11,low:9,close:10}));
  rows[2].low=8;
  rows[4].high=14;
  const replay = {time:120,pos:{side:'buy',pending:'limit',entry:8,tp:13,lots:1},trades:[]};
  const paints = [];
  const { advanceReplay } = runInNewContext([
    section('function firstAtOrAfter(', 'const first = createView('),
    section('function exitCheck(', 'function stats('),
    section('function advanceReplay(', 'function nextReplayStop('),
    'let executingSec; ({advanceReplay})'
  ].join('\n'), {
    replay, num:()=>0, msg:()=>{}, trackBar:()=>{},
    registerFill:(p,t)=>{p.at=t},
    fastest:()=>({data:rows,seconds:60,cursor:{idx:1}}),
    barEnd:(t,s)=>t+s, fillSource:()=>({a:rows,s:60}), syncReplay:()=>paints.push(replay.time)
  });
  advanceReplay(360);
  assert.deepEqual(paints,[300,360]);
  assert.equal(replay.pos,null);
  assert.equal(replay.trades.length,1);
  const [trade]=replay.trades;
  assert.equal(trade.at,120);
  assert.equal(trade.exitTime,240);
  assert.equal(trade.why,'TP');
});

const { I, formingAtr } = runInNewContext([
  section('const I = {', 'const num = id =>'),
  '({I, formingAtr})'
].join('\n'));

test('ATR(1) includes gaps and ATR(2) uses Wilder smoothing', () => {
  const bars = [{high:11,low:9,close:10},{high:16,low:14,close:15},{high:16,low:14,close:15}];
  assert.deepEqual([...I.atr(bars,1)],[2,6,2]);
  assert.deepEqual([...I.atr(bars,2)],[null,4,3]);
  assert.deepEqual([...I.atr(bars,14)],[null,null,null]);
});

test('both ATR readings use only revealed prices on a forming candle', () => {
  const bars = Array.from({length:18},(_,i)=>({high:20+i,low:8,close:10}));
  const partial = {high:12,low:9,close:11};
  for (const n of [1,2,14]) {
    const closed = I.atr(bars,n);
    for (let i=0;i<bars.length;i++) {
      const expected = I.atr([...bars.slice(0,i),partial],n)[i];
      assert.equal(formingAtr(bars,i,partial,n,closed),expected);
    }
  }
});
