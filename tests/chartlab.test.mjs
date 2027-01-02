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

const { rvHistory, rvForming, rvColor, rvDefaults } = runInNewContext([
  section('const rvColors', 'const num = id =>'),
  section('function firstAtOrAfter(', 'function processReplayBar('),
  '({rvHistory, rvForming, rvColor, rvDefaults})'
].join('\n'));

const bar = (day, hour, volume, minute = 0) => ({
  time: Date.UTC(2024, 0, day, hour, minute) / 1000, volume
});

test('RVOL uses preceding matching weekdays, excluding weekends and missing slots', () => {
  const values = [1200, 1450, 1100, 1350, 1400, 999, 999, 777, 2340, 500];
  const rows = values.flatMap((v, i) => [bar(i+1, 8, 9999), bar(i+1, 9, v)]);
  rows[15].volumeMissing = true;
  const { mean } = rvHistory(rows, 5, false);
  for (const i of [9, 11, 15]) assert.equal(mean[i], 0);
  assert.equal(2340 / mean[17], 1.8);
  assert.equal(mean[19], (6500 - 1200 + 2340) / 5);
  assert.equal(rvHistory(rows, 7, false).mean[19], 0);
});

test('cumulative volume resets at broker midnight and excludes later candles', () => {
  const rows = [1, 2, 3].flatMap(d => [bar(d, 0, d), bar(d, 9, d*2), bar(d, 10, 999)]);
  const { totals, mean } = rvHistory(rows, 2, true);
  assert.equal(totals[7], 9);
  assert.equal(mean[7], 4.5);
});

test('forming RVOL matches elapsed minutes without looking ahead', () => {
  const rows = Array.from({length: 8}, (_, i) => i+1).flatMap(d =>
    [bar(d, 8, 3), bar(d, 9, d), bar(d, 9, 999, 15)]);
  const live = cumulative => rvForming(rows, 900, bar(8, 9).time, bar(8, 9, 0, 15).time, 5, cumulative);
  assert.equal(live(false).value, 8/3);
  assert.equal(live(true).value, 11/6);
  rows.at(-1).volume = 1e7;
  assert.equal(live(false).value, 8/3);
});

test('RVOL colour bands apply the chosen boundaries', () => {
  assert.equal(rvColor(1.2, rvDefaults), rvColor(1, rvDefaults));
  assert.notEqual(rvColor(1.21, rvDefaults), rvColor(1, rvDefaults));
  assert.equal(rvColor(1.21, [0.5, 0.8, 1.3, 2]), rvColor(1, rvDefaults));
});

test('third chart can drive replay and stops doing so when hidden', () => {
  const model = runInNewContext([
    section('const first = createView(', 'function drawMarkers()'),
    section('function setMode(', 'function resetButtons()'),
    '({setMode, views, fastest, curBar})'
  ].join('\n'), {
    createView: suffix => ({
      seconds: suffix === '3' ? 300 : suffix === '2' ? 900 : 3600,
      current: () => suffix, dispose() { this.disposed = true; }
    }),
    $: () => ({classList: {toggle() {}}, setAttribute() {}}),
    layouts: {}, dockTransport() {}, applyLayout() {}
  });
  model.setMode(3);
  const third = model.views()[2];
  assert.equal(model.fastest(), third);
  assert.equal(model.curBar(), '3');
  model.setMode(2);
  assert.equal(third.disposed, true);
  assert.equal(model.fastest().seconds, 900);
  model.setMode(1);
  assert.equal(model.fastest().seconds, 3600);
});

test('startup selects side-by-side D1, H4 and M15 with the Chart sidebar', () => {
  const elements = {};
  const model = runInNewContext([
    section('const periods =', 'async function inspectFile('),
    section('const first = createView(', 'function drawMarkers()'),
    section('const layouts=', 'const canBuild='),
    'resetButtons();',
    section('setMode(3);', 'overlayFrame();'),
    '({chartCount, lastSettings, intervalOf})'
  ].join('\n'), {
    createView: () => ({setup() {}}),
    $: id => elements[id] ??= {classList: {toggle() {}}, setAttribute() {}},
    num: id => +elements[id].value,
    dockTransport() {},
    switchTab: panel => assert.equal(panel, 'chartPanel')
  });
  assert.equal(model.chartCount, 3);
  assert.equal(elements.layout.value, 'side');
  assert.deepEqual(['tf', 'tf2', 'tf3'].map(id => +elements[id].value), [86400, 14400, 900]);
  assert.equal(model.intervalOf(demoData()), 900);
  assert.equal(model.intervalOf([{time: 0}, {time: 3600}]), 3600);
});

test('default overlays include the five levels and session shading', () => {
  const defaults = [...html.matchAll(/<input\b[^>]*\bchecked\b[^>]*>/g)]
    .map(([tag]) => tag.match(/id="([^"]+)"/)?.[1]);
  for (const id of ['l_d','l_w','l_m','l_3d','l_3w','s_on']) assert.ok(defaults.includes(id), id);
  for (const id of ['s_current','s_previous','rvShow','i_vol']) assert.ok(!defaults.includes(id), id);
});

test('a clicked candle centres the matching bar on the other charts', () => {
  const shift = (bars, tfSec, last = bars.length - 1, autoScale = true) => runInNewContext([
    section('const periods =', 'async function inspectFile('),
    `const cursor = {idx: last}, rightSpace = () => 8;
    let scrolled = null, priceRange = {from: 10, to: 20};
    const chart = {timeScale: () => ({
      width: () => 600, options: () => ({barSpacing: 6}), scrollToPosition: x => {scrolled = x}
    })};
    const candle = {priceScale: () => ({
      options: () => ({autoScale}), getVisibleRange: () => priceRange, setVisibleRange: r => {priceRange = r}
    })};`,
    section('function shiftTo(', 'function clearPointer('),
    section('function idxOf(', 'function drawMarkers()'),
    '({shiftTo, get scrolled() {return scrolled}, get priceRange() {return priceRange}})'
  ].join('\n'), {bars, tfSec, last, autoScale});
  const m15 = Array.from({length: 400}, (_, i) => ({time: 3600 + i * 900}));

  let view = shift(m15, 900);
  assert.equal(view.shiftTo(14400, 28800, 15), true);
  assert.equal(view.scrolled, 12 - 399 + 50);
  // Near the latest candle, keep the normal right margin.
  assert.equal(view.shiftTo(m15[398].time, m15[399].time, 15), true);
  assert.equal(view.scrolled, 8);
  // The daily candle opens before the first M15 bar.
  assert.equal(view.shiftTo(0, 86400, 15), true);
  assert.equal(view.scrolled, 0 - 399 + 50);

  // No matching history, or not revealed by the replay yet.
  view = shift(m15, 900);
  assert.equal(view.shiftTo(-86400, 0, 15), false);
  assert.equal(shift(m15, 900, 5).shiftTo(14400, 28800, 15), false);
  assert.equal(view.scrolled, null);

  // Only a manually zoomed price axis needs moving.
  view.shiftTo(14400, 28800, 40);
  assert.deepEqual({...view.priceRange}, {from: 10, to: 20});
  view = shift(m15, 900, 399, false);
  view.shiftTo(14400, 28800, 40);
  assert.deepEqual({...view.priceRange}, {from: 35, to: 45});
});

const settings = {s_tz: 'Europe/Sofia', s_as1: '09:00', s_as2: '18:00', s_lo1: '08:00', s_lo2: '17:00', s_ny1: '08:00', s_ny2: '17:00'};
const { strategyTools, serverToUTC, sessionStart, sessionWindows, PRESETS } = runInNewContext([
  section('const periods =', 'async function inspectFile('),
  section('function normalTF(', 'function parseCSV('),
  section('function resample(', 'function demoData('),
  section('const I = {', 'const num = id =>'),
  section('const SESS = [', 'const sessionHistory ='),
  section('const canBuild=', '\n'),
  section('function strategyTools(', '/* ---------- Backtest'),
  section('const PRESETS = {', 'function runBacktest('),
  '({strategyTools, serverToUTC, sessionStart, sessionWindows, PRESETS})'
].join('\n'), {
  $: id => ({value: settings[id]})
});

// Two months of M5 candles with weekend gaps, a 01:00 open each day and some missing bars.
function history(seed = 7) {
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647, rows = [];
  let price = 100;
  for (let time = Date.UTC(2024, 1, 20) / 1000; rows.length < 11000; time += 300) {
    const day = new Date(time * 1000).getUTCDay();
    if (day === 0 || day === 6 || time % 86400 < 3600 || random() < 0.01) continue;
    const open = price, close = open + (random() - 0.5) * 2;
    rows.push({time, open, close, high: Math.max(open, close) + random() * 0.4,
      low: Math.min(open, close) - random() * 0.4, volume: 1 + Math.floor(random() * 50)});
    price = close + (random() - 0.5) * 0.6;
  }
  return rows;
}
const m5 = history(), m15 = resample(m5, 900);
const plain = v => v && typeof v === 'object' ? {...v} : v;

function readings({b, ind}) {
  const frames = {own: ind, H1: ind.tf('H1'), H4: ind.tf('H4'), ago: ind.tf('H4').ago(2), D1: ind.tf('D1'), W1: ind.tf('W1'), M5: ind.tf('M5')};
  const out = {bClose: b.close};
  for (const [name, f] of Object.entries(frames)) {
    for (const k of ['time', 'open', 'high', 'low', 'close', 'volume']) out[name + k] = f[k];
    for (const k of ['ema', 'sma', 'rsi', 'atr', 'highest', 'lowest']) out[name + k] = f[k](5);
    out[name + 'bull'] = f.fvg().bull; out[name + 'bear'] = f.fvg().bear;
    if (!['D1', 'W1'].includes(name)) { out[name + 'rvol'] = f.rvol(5); out[name + 'cumulative'] = f.rvol(5, true); }
  }
  for (const name of ['Asia', 'London', 'New York']) for (const [k, a] of Object.entries(ind.session(name))) out[name + k] = a;
  return out;
}

test('strategy values never depend on later candles', () => {
  const full = readings(strategyTools(m15, 900, m5, 300));
  const seen = new Set();
  for (let i = 3; i < m15.length; i += 97) {
    const clock = m15[i].time + 900;
    const cut = readings(strategyTools(m15.slice(0, i + 1), 900, m5.filter(x => x.time < clock), 300));
    for (const k in full) {
      assert.deepEqual(plain(cut[k][i]), plain(full[k][i]), k + ' at ' + i);
      if (full[k][i] != null) seen.add(k);
    }
  }
  assert.deepEqual(Object.keys(full).filter(k => !seen.has(k)), []);
});

test('other timeframes change exactly when their candle closes', () => {
  const {ind} = strategyTools(m15, 900, m5, 300), h4 = ind.tf('h4'), rows = resample(m5, 14400);
  const ema = I.ema(rows.map(b => b.close), 20);
  m15.forEach((b, i) => {
    const j = rows.findLastIndex(r => r.time + 14400 <= b.time + 900);
    assert.equal(h4.close[i], rows[j]?.close);
    assert.equal(h4.ago(1).high[i], rows[j - 1]?.high);
    assert.equal(h4.ema(20)[i], ema[j] ?? undefined);
  });
  const i = m15.findIndex(b => b.time % 86400 === 11 * 3600 + 2700);
  assert.equal(h4.time[i] % 86400, 8 * 3600);
  assert.equal(h4.time[i - 1] % 86400, 4 * 3600);
  // Warm-up must not look like a bullish or bearish bias.
  assert.equal(h4.close[20] > h4.ema(50)[20] || h4.close[20] < h4.ema(50)[20], false);
});

test('rolling highs, FVGs and sessions match a direct calculation', () => {
  const {ind} = strategyTools(m15, 900, m5, 300), gaps = ind.fvg(), high = ind.highest(20);
  const london = ind.session('london'), window = sessionWindows()[1];
  const starts = m15.map(b => sessionStart(window, serverToUTC(b.time)));
  for (let i = 30; i < m15.length; i += 13) {
    assert.equal(high[i], Math.max(...m15.slice(i - 19, i + 1).map(b => b.high)));
    let bull, bear;
    for (let j = i; j >= 2 && !(bull && bear); j--) {
      const a = m15[j - 2], c = m15[j], later = m15.slice(j + 1, i + 1);
      if (!bull && c.low > a.high && later.every(b => b.low > a.high)) bull = {top: c.low, bottom: a.high, time: c.time, i: j};
      if (!bear && c.high < a.low && later.every(b => b.high < a.low)) bear = {top: a.low, bottom: c.high, time: c.time, i: j};
    }
    assert.deepEqual(plain(gaps.bull[i]), bull);
    assert.deepEqual(plain(gaps.bear[i]), bear);

    const now = starts[i], past = starts.slice(0, i + 1);
    const last = past.filter(s => s != null && s !== now).at(-1);
    const range = s => m15.slice(0, i + 1).filter((_, j) => s != null && starts[j] === s);
    assert.equal(london.active[i], now != null);
    assert.equal(london.high[i], now == null ? undefined : Math.max(...range(now).map(b => b.high)));
    assert.equal(london.prevLow[i], last == null ? undefined : Math.min(...range(last).map(b => b.low)));
  }
});

test('reading a future candle stops the strategy with a clear reason', () => {
  const tools = strategyTools(m15, 900, m5, 300), {b, ind} = tools, h4 = ind.tf('H4');
  assert.equal(b.close[11], m15[11].close); // preparing whole arrays before onBar is allowed
  tools.seek(10);
  assert.equal(b.close[10], m15[10].close);
  assert.equal(b.close.length, m15.length);
  assert.equal(b.high.slice(5, 11).length, 6);
  assert.throws(() => b.close[11], /b\.close\[11\] is a future candle when onBar\(10\)/);
  assert.throws(() => ind.ema(5)[11], /ind\.ema\(5\)\[11\]/);
  assert.throws(() => h4.close[11], /H4 close\[11\]/);
  assert.throws(() => ind.fvg().bull[11], /fvg/);
  assert.throws(() => ind.session('Asia').prevHigh[11], /Asia prevHigh/);
  assert.throws(() => Math.max(...b.high), /future candle/);
});

test('strategy data explains unavailable timeframes and sessions', () => {
  const {ind} = strategyTools(m15, 900, m15, 900);
  assert.throws(() => ind.tf('4H'), /Unknown timeframe "4H"/);
  assert.throws(() => ind.tf('M5'), /M5 candles cannot be built from M15/);
  assert.throws(() => ind.session('Sydney'), /Asia, London or New York/);
  assert.throws(() => ind.ema(), /whole number/);
  assert.throws(() => ind.tf('D1').rvol(), /below D1/);
  const h4 = resample(m5, 14400);
  assert.throws(() => strategyTools(h4, 14400, m5, 300).ind.session('Asia'), /Chart 1 below H4/);
});

test('bundled onBar examples run and return usable stops', () => {
  let count = 0;
  for (const [name, code] of Object.entries(PRESETS).filter(([, code]) => code.includes('function onBar('))) {
    const tools = strategyTools(m15, 900, m5, 300);
    const onBar = new Function('b', 'ind', code + '\nreturn onBar')(tools.b, tools.ind);
    let signals = 0;
    m15.forEach((b, i) => {
      tools.seek(i);
      const s = onBar(i);
      if (!s) return;
      signals++;
      assert.ok(s.side === 'buy' ? s.sl < b.close && s.tp > b.close : s.sl > b.close && s.tp < b.close, name);
    });
    assert.ok(signals, name);
    count++;
  }
  assert.equal(count, 5);
});
