# ChartLab

Replay historical candles, practise trades on two synchronised charts and review entries and exits in a local journal. ChartLab runs in a browser and includes synthetic demo data. You can also backtest JavaScript strategies against imported history.

[Project board](https://github.com/users/torikiki/projects/1) · [Issues](https://github.com/torikiki/chartlab/issues) · [Download ZIP](https://github.com/torikiki/chartlab/archive/refs/heads/main.zip)

## Start a replay

1. Download and extract the ZIP, or clone this repository.
2. Open **index.html** in Edge or Chrome. No build or installation is required for this mode.
3. Click **Try demo**, choose **Pick start** and click a candle. Replay starts at its close.
4. Press **Space** to play or pause. Use **←** and **→** to step through candles. Open **Journal** to review trades, screenshots and performance.

## Compare two ATR periods

The chart header shows ATR(14) and a second ATR that defaults to ATR(1). Click the teal ATR label or open **Chart → Indicators → Second ATR period**. Enter a positive whole number and press **Enter**. Each chart uses its own timeframe. The browser remembers the period, and saved replays keep their own settings.

ATR(1) shows the candle’s true range, including any gap from the previous close. Longer periods use Wilder smoothing. Both readings follow the crosshair and use only prices already revealed during replay.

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
