// MT5 Script | MQL5/Scripts | Compile, then run once on any chart.
// Keep all exported chunks in the same feed folder for incremental updates.
// Load that folder in ChartLab and choose M1 on Chart 1 for a one-minute test.
// To rebuild missing middle chunks, move the entire symbol/timeframe set
// out of the feed folder before a fresh export. Never mix broker feeds.
#property script_show_inputs
#property version "1.10"
#property description "Export closed MT5 candles for ChartLab. Leaves existing CSVs intact."

enum ExportSelection
{
   EXPORT_M1_ONLY = 0,     // M1 only
   EXPORT_ALL_FRAMES = 1,  // M1, M5, M15, H1, H4, D1
   EXPORT_ORIGINAL = 2     // M5, M15, H1, H4, D1
};
input ExportSelection InpFrames = EXPORT_M1_ONLY;       // Timeframes
input string InpSymbols = "EURUSD.i,NDX100,XAUUSD";    // Broker symbols (blank = chart symbol)
input int InpM1Bars = 0;                               // M1 history depth (0 = all available)

const string ROOT = "SessionDeskHistory";
const int FILE_ROWS = 20000;
ENUM_TIMEFRAMES frames[] = {PERIOD_M1, PERIOD_M5, PERIOD_M15, PERIOD_H1, PERIOD_H4, PERIOD_D1};

// Encode unsafe filename characters, including the escape marker itself.
string FilePart(const string value)
{
   string result = "";
   for(int i = 0; i < StringLen(value); i++)
   {
      ushort c = StringGetCharacter(value, i);
      if((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') ||
         (c >= '0' && c <= '9') || c == '-' || c == '.')
         result += StringSubstr(value, i, 1);
      else
         result += StringFormat("~%04X", (int)c);
   }
   return result;
}

string CsvField(string value)
{
   StringReplace(value, "\"", "\"\"");
   return "\"" + value + "\"";
}

bool SavedRange(const string folder, const string prefix, datetime &first, datetime &last)
{
   first = 0;
   last = 0;
   string name;
   long search = FileFindFirst(folder + prefix + "*.csv", name);
   if(search == INVALID_HANDLE)
      return true;
   bool valid = true;
   do
   {
      string bounds = StringSubstr(name, StringLen(prefix),
                                  StringLen(name) - StringLen(prefix) - 4);
      string pair[];
      if(StringSplit(bounds, '-', pair) != 2) { valid = false; break; }
      long lo = StringToInteger(pair[0]), hi = StringToInteger(pair[1]);
      if(lo <= 0 || hi < lo || bounds != IntegerToString(lo) + "-" + IntegerToString(hi))
      { valid = false; break; }
      if(first == 0 || lo < first) first = (datetime)lo;
      if(hi > last) last = (datetime)hi;
   }
   while(FileFindNext(search, name));
   FileFindClose(search);
   return valid;
}

bool WriteChunk(const string folder, const string prefix, const string symbol,
                const string tfName, const MqlRates &rows[])
{
   int count = ArraySize(rows);
   string file = folder + prefix + IntegerToString(rows[0].time) + "-" +
                 IntegerToString(rows[count-1].time) + ".csv";
   string temp = file + ".part";
   int handle = FileOpen(temp, FILE_WRITE | FILE_TXT | FILE_ANSI, 0, CP_UTF8);
   if(handle == INVALID_HANDLE) return false;
   int digits = (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS);
   string header = "symbol,timeframe,broker_time,open,high,low,close,tick_volume,real_volume,spread_points\r\n";
   bool ok = FileWriteString(handle, header) > 0;
   string fields = CsvField(symbol) + "," + tfName + ",";
   for(int i = 0; ok && i < count && !IsStopped(); i++)
   {
      string line = fields + TimeToString(rows[i].time, TIME_DATE | TIME_SECONDS) + "," +
                    DoubleToString(rows[i].open, digits) + "," + DoubleToString(rows[i].high, digits) + "," +
                    DoubleToString(rows[i].low, digits) + "," + DoubleToString(rows[i].close, digits) + "," +
                    IntegerToString(rows[i].tick_volume) + "," + IntegerToString(rows[i].real_volume) + "," +
                    IntegerToString(rows[i].spread) + "\r\n";
      ok = FileWriteString(handle, line) > 0;
   }
   ResetLastError();
   FileFlush(handle);
   if(GetLastError() != 0) ok = false;
   FileClose(handle);
   if(ok && !IsStopped() && FileMove(temp, 0, file, 0)) return true;
   FileDelete(temp);
   return false;
}

// Re-locate the anchor by timestamp every batch. Live bar rollovers do not
// change either endpoint. Extend older ranges backwards to support retries.
bool ExportRange(const string folder, const string prefix, const string symbol,
                 const ENUM_TIMEFRAMES tf, const string tfName, datetime lower,
                 datetime upper, const bool backwards, int &written)
{
   while(lower <= upper && !IsStopped())
   {
      int oldShift = iBarShift(symbol, tf, lower, true);
      int newShift = iBarShift(symbol, tf, upper, true);
      if(newShift < 1 || oldShift < newShift) return false;
      int count = MathMin(FILE_ROWS, oldShift - newShift + 1);
      datetime begin = backwards ? iTime(symbol, tf, newShift + count - 1) : lower;
      datetime end = backwards ? upper : iTime(symbol, tf, oldShift - count + 1);
      MqlRates rows[];
      if(begin < lower || end > upper || CopyRates(symbol, tf, begin, end, rows) != count)
         return false;
      if(rows[0].time != begin || rows[count-1].time != end) return false;
      for(int j = 1; j < count; j++)
         if(rows[j].time <= rows[j-1].time) return false;
      if(!WriteChunk(folder, prefix, symbol, tfName, rows)) return false;
      written += count;
      if((backwards && begin == lower) || (!backwards && end == upper)) return true;
      datetime anchor = backwards ? begin : end;
      int shift = iBarShift(symbol, tf, anchor, true);
      if(shift < 1) return false;
      datetime next = iTime(symbol, tf, shift + (backwards ? 1 : -1));
      if(backwards) { if(next < lower || next >= begin) return false; upper = next; }
      else          { if(next > upper || next <= end) return false; lower = next; }
   }
   return !IsStopped();
}

// Ask for deeper history in bounded pages. A broker can return a partial
// page while history downloads. Retry from the last available position.
// Bar zero is excluded, even when the market is closed.
bool LoadWindow(const string symbol, const ENUM_TIMEFRAMES tf,
                datetime &oldest, datetime &latest)
{
   long capacity = TerminalInfoInteger(TERMINAL_MAXBARS) - 1;
   if(capacity < 1) return false;
   int limit = (int)MathMin(capacity, 2147483646);
   if(tf == PERIOD_M1 && InpM1Bars > 0) limit = MathMin(limit, InpM1Bars);
   datetime probe[];
   int depth = 0, stalled = 0;
   while(depth < limit && !IsStopped())
   {
      int want = MathMin(FILE_ROWS, limit - depth);
      int got = CopyTime(symbol, tf, depth + 1, want, probe);
      if(got > 0)
      {
         depth += got;
         stalled = 0;
         long first = SeriesInfoInteger(symbol, tf, SERIES_SERVER_FIRSTDATE);
         if(first > 0 && probe[0] <= (datetime)first) break;
         continue;
      }
      if(++stalled >= 3) break;
      Sleep(500);
   }
   if(IsStopped() || depth < 1 || !SeriesInfoInteger(symbol, tf, SERIES_SYNCHRONIZED))
      return false;
   oldest = iTime(symbol, tf, depth);
   latest = iTime(symbol, tf, 1);
   if(oldest <= 0 || latest < oldest) return false;
   string label = StringSubstr(EnumToString(tf), 7);
   PrintFormat("%s %s: %d closed bars, %s to %s (broker time)",
               symbol, label, depth, TimeToString(oldest), TimeToString(latest));
   if(depth == capacity)
      Print("Reached Max bars in chart. Increase it and restart MT5 for a deeper export.");
   else if(depth < limit && stalled > 0)
      Print("Reached available history. Rerun after synchronization to check for older bars.");
   ResetLastError();
   return true;
}

bool ExportSeries(const string folder, const string symbol, const ENUM_TIMEFRAMES tf, int &written)
{
   string tfName = StringSubstr(EnumToString(tf), 7); // PERIOD_M5 -> M5
   string prefix = FilePart(symbol) + "_" + tfName + "_";
   datetime firstSaved, lastSaved;
   if(!SavedRange(folder, prefix, firstSaved, lastSaved)) return false;
   datetime oldest, latest;
   if(!LoadWindow(symbol, tf, oldest, latest)) return false;
   if(firstSaved == 0)
      return ExportRange(folder, prefix, symbol, tf, tfName, oldest, latest, true, written);
   if(firstSaved > latest)
   {
      Print("Saved candles are newer than terminal history. Check the broker feed.");
      return false;
   }
   // Append first. A small depth setting must never silently skip the gap
   // between the previous export and the current history window.
   if(latest > lastSaved)
   {
      int shift = iBarShift(symbol, tf, lastSaved, true);
      if(shift < 2)
      {
         Print("Cannot locate last saved candle. Load more history and rerun.");
         return false;
      }
      datetime after = iTime(symbol, tf, shift - 1);
      if(after <= lastSaved || after > latest ||
         !ExportRange(folder, prefix, symbol, tf, tfName, after, latest, false, written)) return false;
   }
   if(oldest < firstSaved)
   {
      int shift = iBarShift(symbol, tf, firstSaved, true);
      if(shift < 1) return false;
      datetime before = iTime(symbol, tf, shift + 1);
      if(before < oldest || before >= firstSaved ||
         !ExportRange(folder, prefix, symbol, tf, tfName, oldest, before, true, written)) return false;
   }
   return true;
}

void OnStart()
{
   if(InpM1Bars < 0) { Print("Set M1 history depth to zero or a positive bar count."); return; }
   string server = AccountInfoString(ACCOUNT_SERVER);
   if(server == "" || !TerminalInfoInteger(TERMINAL_CONNECTED))
   { Print("Connect to your broker before exporting."); return; }
   string folder = ROOT + "\\feed-" + FilePart(server) + "\\";
   int lock = FileOpen(folder + "export.lock", FILE_WRITE | FILE_BIN);
   if(lock == INVALID_HANDLE) { Print("Could not open export folder or another export is running."); return; }
   string symbols[];
   string list = InpSymbols;
   StringTrimLeft(list); StringTrimRight(list);
   if(list == "") list = _Symbol;
   int total = StringSplit(list, ',', symbols), filesFailed = 0, written = 0;
   for(int s = 0; s < total && !IsStopped(); s++)
   {
      StringTrimLeft(symbols[s]); StringTrimRight(symbols[s]);
      if(symbols[s] == "") continue;
      if(!SymbolSelect(symbols[s], true))
      { Print("Unknown Market Watch symbol: ", symbols[s]); filesFailed++; continue; }
      for(int f = 0; f < ArraySize(frames) && !IsStopped(); f++)
      {
         if(InpFrames == EXPORT_M1_ONLY && frames[f] != PERIOD_M1) continue;
         if(InpFrames == EXPORT_ORIGINAL && frames[f] == PERIOD_M1) continue;
         Print("Checking ", symbols[s], " ", EnumToString(frames[f]), " ...");
         int prior = written;
         ResetLastError();
         if(!ExportSeries(folder, symbols[s], frames[f], written))
         {
            PrintFormat("Incomplete: %s %s (MT5 error %d). Check history and rerun.",
                        symbols[s], EnumToString(frames[f]), GetLastError());
            filesFailed++;
         }
         else PrintFormat("%s %s: %d new bars written.", symbols[s], EnumToString(frames[f]), written - prior);
      }
   }
   FileClose(lock);
   PrintFormat("Exported %d closed candles. Failures: %d. CSV folder: %s\\MQL5\\Files\\%s",
               written, filesFailed, TerminalInfoString(TERMINAL_DATA_PATH), folder);
}
