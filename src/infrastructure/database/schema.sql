-- candles table for raw OHLCV data
CREATE TABLE IF NOT EXISTS candles (
    symbol TEXT NOT NULL,
    timeframe TEXT NOT NULL,
    open_time INTEGER NOT NULL,
    open REAL NOT NULL,
    high REAL NOT NULL,
    low REAL NOT NULL,
    close REAL NOT NULL,
    volume REAL NOT NULL,
    PRIMARY KEY (symbol, timeframe, open_time)
);

-- aggregated_candles for 1h or other higher timeframes
CREATE TABLE IF NOT EXISTS aggregated_candles (
    symbol TEXT NOT NULL,
    timeframe TEXT NOT NULL,
    open_time INTEGER NOT NULL,
    open REAL NOT NULL,
    high REAL NOT NULL,
    low REAL NOT NULL,
    close REAL NOT NULL,
    volume REAL NOT NULL,
    PRIMARY KEY (symbol, timeframe, open_time)
);

-- trades table to store executed trade results
CREATE TABLE IF NOT EXISTS trades (
    id TEXT PRIMARY KEY,
    symbol TEXT NOT NULL,
    side TEXT NOT NULL CHECK(side IN ('LONG', 'SHORT')),
    entry_price REAL NOT NULL,
    exit_price REAL,
    quantity REAL NOT NULL,
    pnl REAL,
    pnl_percentage REAL,
    fees REAL,
    entry_time INTEGER NOT NULL,
    exit_time INTEGER,
    exit_reason TEXT CHECK(exit_reason IN ('STOP_LOSS', 'TAKE_PROFIT', 'MANUAL', 'LIQUIDATION')),
    backtest_id TEXT,
    FOREIGN KEY (backtest_id) REFERENCES backtest_runs(id)
);

-- backtest_runs to keep track of simulation history
CREATE TABLE IF NOT EXISTS backtest_runs (
    id TEXT PRIMARY KEY,
    strategy_name TEXT NOT NULL,
    config_json TEXT NOT NULL,
    start_time INTEGER NOT NULL,
    end_time INTEGER NOT NULL,
    total_pnl REAL,
    win_rate REAL,
    trades_count INTEGER,
    created_at INTEGER DEFAULT (strftime('%s', 'now'))
);

-- equity_curve for tracking portfolio performance over time
CREATE TABLE IF NOT EXISTS equity_curve (
    run_id TEXT NOT NULL,
    timestamp INTEGER NOT NULL,
    equity REAL NOT NULL,
    PRIMARY KEY (run_id, timestamp),
    FOREIGN KEY (run_id) REFERENCES backtest_runs(id)
);

-- Indexes for faster lookups
CREATE INDEX IF NOT EXISTS idx_candles_symbol_timeframe ON candles(symbol, timeframe);
CREATE INDEX IF NOT EXISTS idx_trades_backtest_id ON trades(backtest_id);
