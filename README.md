# ChartLab

Replay historical candles, practise trades on up to three synchronised charts and review entries and exits in a local journal. ChartLab runs in a browser and includes synthetic demo data. You can also backtest JavaScript strategies against imported history.

[Project board](https://github.com/users/torikiki/projects/1) · [Issues](https://github.com/torikiki/chartlab/issues) · [Download ZIP](https://github.com/torikiki/chartlab/archive/refs/heads/main.zip)

## Start a replay

1. Download and extract the ZIP, or clone this repository.
2. Open **index.html** in Edge or Chrome. No build or installation is required for this mode.
3. Click **Try demo**, choose **Pick start** and click a candle. Replay starts at its close.
4. Press **Space** to play or pause. Use **←** and **→** to step through candles. Open **Journal** to review trades, screenshots and performance.

## Compare timeframes

ChartLab opens with **D1, H4 and M15** side by side and the **Chart** sidebar visible. On first load, EURUSD.i takes priority when available. Session shading and all five previous high/low levels start enabled. If your history is too coarse for M15, ChartLab uses an available timeframe.

Choose **2 charts** or **3 charts** in the toolbar. Click the active button again for a single chart. Each chart has its own timeframe selector. All charts share the symbol, replay clock, crosshair and trades. The shortest visible timeframe controls replay steps. Scripted strategies run on Chart 1.

Click a candle to bring the other charts to the same moment. For example, click an H4 candle and H1 and M15 move to its open. The next replay step returns every chart to the latest candle.

With three charts, **Main + two** puts Chart 1 on the left and stacks the others on the right. You can also choose **Side by side** or **Stacked**. Drag a divider to resize the charts or double-click to reset it. Narrow windows stack the charts automatically. Saved replays remember the timeframes and layout.

## Relative volume at time

Click **RVOL** beside ATR or open **Chart → Relative volume at time**. The intraday header shows RVOL over five sessions by default. Tick **Relative volume at time** to show the histogram. Choose 5, 7, 10, 20 or a custom number of sessions and adjust the colour thresholds. The dashed line marks 1×, the historical average. A reading of 1.80× means 80% more volume than usual.

- **Regular** compares each candle with earlier candles at the same broker time.
- **Cumulative** compares volume since broker midnight through the same time of day.

ChartLab uses tick volume when available. It skips weekends and missing time slots. A dash appears until enough matching sessions have a positive average. During replay, forming candles compare the elapsed portion with the same portion of earlier sessions. The journal keeps its separate M5 comparison over 14 sessions.

## Compare two ATR periods

The chart header shows ATR(14) and a second ATR that defaults to ATR(1). Click the teal ATR label or open **Chart → Indicators → Second ATR period**. Enter a positive whole number and press **Enter**. Each chart uses its own timeframe. The browser remembers the period, and saved replays keep their own settings.

ATR(1) shows the candle’s true range, including any gap from the previous close. Longer periods use Wilder smoothing. Both readings follow the crosshair and use only prices already revealed during replay.

## Backtest across timeframes

Strategies run on **Chart 1**. An `onBar(i)` strategy can also read higher timeframes, sessions, previous highs and lows, FVGs and RVOL. Set Chart 1 to M15, open **Backtest** and pick **H4 trend + London FVG retest** to see a full example. The bundled strategies show how to write rules. They are not tested trading systems.

```js
const h4 = ind.tf('H4'), trend = h4.ema(50), d1 = ind.tf('D1');
const london = ind.session('London'), atr = ind.atr(14);

function onBar(i) {
  const c = b.close[i], risk = 1.5 * atr[i];
  // H4 bullish, London open, and price closes above the previous day high.
  if (h4.close[i] > trend[i] && london.active[i] && b.close[i-1] <= d1.high[i] && c > d1.high[i])
    return {side: 'buy', sl: c - risk, tp: c + 2 * risk};
}
```

- Use the same index `i` everywhere. `ind.tf('H4')` gives the last H4 candle that had **closed** when Chart 1's candle `i` closed.
- Sessions use the times in the **Chart** tab. `high` and `low` cover the open session. `prevHigh` and `prevLow` cover the last completed one.
- `ind.fvg().bull[i]` is the newest unfilled bullish gap, with `top`, `bottom` and the index `i` where it formed.
- Values are `undefined` until there is enough history, so comparisons with them are false.
- Reading a future candle inside `onBar`, such as `b.close[i+1]`, stops the run with an error. Code outside `onBar`, and `run` or `backtest` scripts, can read the full history and are not checked.

Open **Timeframes, sessions, levels and FVGs** in the Backtest tab for the full list.

## Jump to a trading time

During replay, click **Next 09:00** or press **J** to fast-forward and pause. The button shows the next stop. By default, each press moves to 09:00, then 14:00, then 09:00 on the next available day, using the broker clock. **Play** still runs continuously.

Use the arrow beside **Next** to edit the times or untick **Second time** for one stop per day. The browser remembers your choices. If a time falls inside a source candle, select a finer timeframe or change the time. Gaps without a candle closing at the target are skipped.

A jump to 09:00 on M15 shows the candle that opened at 08:45. Pending orders, stops and targets are processed as in normal replay. Confirm or cancel any draft before jumping.

## Run at a consistent local address

On Windows with Python 3 installed, double-click **Start-ChartLab.cmd**. It opens the bundled app in Edge. To use a different ChartLab HTML file, drag it onto the launcher.

On macOS or Linux, run `python3 -I ChartLab.py` from the repository folder.

The launcher serves the selected HTML at [http://127.0.0.1:8765/](http://127.0.0.1:8765/). Keep the terminal open. Press **Ctrl+C** to stop it. Restart after editing the HTML. If another ChartLab window is already running, the launcher stops and asks you to close it first.

## Bring your journal with you

**Before switching files, browsers or local addresses**, open your current copy and select **Journal → Backup JSON**. Keep the original CSVs separately. If the journal is empty in the new copy, use **Journal → Import backup** and reload your CSVs. The backup includes journal collections and saved chart snapshots.

GitHub stores the application code. Your browser keeps local journal data, settings and drawings. Keep backups and broker data outside the repository.

## Use MetaTrader 5 history

1. Copy [SessionDeskHistoryExport_M1.mq5](mt5/SessionDeskHistoryExport_M1.mq5) into the terminal's `MQL5/Scripts` folder, compile in MetaEditor and run it on a chart.
2. Set **InpSymbols** to your broker's symbols, or clear it for just the chart symbol. Choose M1 only (default) or all supported timeframes.
3. In ChartLab, use **Load folder** and select the matching `feed-…` folder under `MQL5/Files/SessionDeskHistory`. Keep chunks from the same feed together. Times use the broker clock.
4. Choose **M1** on Chart 1 for one-minute replay. Coarser data alone cannot supply minute candles.

You can also use **Load CSV files**. Each file should contain one symbol and timeframe. For example, save this synthetic sample as `TEST_M1.csv` to see the column format.

```csv
symbol,timeframe,broker_time,open,high,low,close,tick_volume,real_volume,spread_points
TEST,M1,2024.01.02 10:00:00,10,12,9,11,30,1,2
TEST,M1,2024.01.02 10:01:00,11,13,8,12,40,2,3
```

## Development

Edit [index.html](index.html) directly. It includes the styles, chart library and app logic so a single file remains portable. Strategy code runs in the page, so only run scripts you trust.

Run the checks from the repository root with Python 3 and Node.js 20 or newer. They use standard libraries and synthetic candles.

```sh
python3 -m unittest discover -s tests -v
node --test tests/chartlab.test.mjs
```

## Licence

ChartLab’s original code and documentation use the [ChartLab Source-Available License](LICENSE). The Apache 2.0 base terms and the Commons Clause v1.0 condition apply together.

You can use ChartLab at home or at work, modify it and share free copies under these terms. Selling ChartLab or charging for a product or service whose value comes entirely or substantially from ChartLab requires separate permission.

See [NOTICE](NOTICE) for third-party credits and terms.

The embedded TradingView [Lightweight Charts™](https://www.tradingview.com/lightweight-charts/) v5.0.8 includes a ChartLab modification for screenshot rendering. The source retains TradingView's copyright, modification notice and Apache 2.0 licence.
