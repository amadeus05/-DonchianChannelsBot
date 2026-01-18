/**
 * Standard OHLCV Candle data
 */
export interface Candle {
    timestamp: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    isClosed: boolean; // CRITICAL: Ensures processing only confirmed data
}

/**
 * Aggregated candle for Higher Time Frame (HTF)
 */
export interface AggregatedCandle extends Candle {
    timeframe: string;
}

/**
 * Snapshot of the market state for a specific symbol
 */
export interface MarketState {
    symbol: string;
    price: number;
    atr: number;
    volatility: number;
    trend: 'UP' | 'DOWN' | 'SIDEWAYS';
    updatedAt: number;
}

/**
 * Active trading position details
 */
export interface Position {
    id: string;
    symbol: string;
    side: 'LONG' | 'SHORT';
    entryPrice: number;
    quantity: number;
    leverage: number;
    stopLoss: number;
    takeProfit: number;
    entryTime: number;
    status: 'OPEN' | 'CLOSING' | 'CLOSED';
}

import { DonchianResult } from './indicators/DonchianChannel';
import { HTFTrendResult } from './indicators/HTFTrendFilter';

/**
 * StrategyContext - The unified data snapshot for strategy decision making.
 * 
 * WHY IS THIS IMPORTANT:
 * 1. DECISION ATOMICITY: The strategy receives all necessary data at once.
 * 2. TESTABILITY: We can easily mock this context in unit tests for strategy logic.
 * 3. ZERO LOOKAHEAD: By including only confirmed indicator data and closed candles.
 */
export interface StrategyContext {
    symbol: string;
    timeframe: string;

    // Market Data
    currentCandle: Candle;            // The latest finished bar
    history: Candle[];                // Historical buffer for extra volatility/volume analysis

    // Indicator States
    indicators: {
        donchian: DonchianResult;       // Upper/Lower/Middle boundaries (excludes current candle)
        lwti: number | null;            // Smoothed LWTI value
        htfTrend: HTFTrendResult;       // 1h Trend (mapped to LTF timestamp)
        volume: {
            isSpiked: boolean | null;
            ratio: number;
        };
        nearestLevels?: { resistance: number | null, support: number | null };
    };

    // Trade State
    position: Position | null;        // Active trade info if exists
    accountBalance: number;           // Current USDT balance for position sizing
}

/**
 * Outcome of a closed trade
 */
export interface TradeResult {
    id: string;
    symbol: string;
    side: 'LONG' | 'SHORT';
    entryPrice: number;
    exitPrice: number;
    quantity: number;
    pnl: number;
    pnlPercentage: number;
    leverage: number;
    fees: number;
    entryTime: number;
    exitTime: number;
    exitReason: 'STOP_LOSS' | 'TAKE_PROFIT' | 'MANUAL' | 'LIQUIDATION';
}

/**
 * Report Statistics per Symbol
 */
export interface SymbolStats {
    symbol: string;
    trades: number;
    wins: number;
    losses: number;
    netPnl: number;
    avgTrade: number;
}

/**
 * Single point in the account equity history
 */
export interface EquityPoint {
    timestamp: number;
    balance: number;
}

/**
 * Comprehensive Backtest Result
 */
export interface BacktestReport {
    trades: TradeResult[];
    finalBalance: number;
    totalPnl: number;
    totalFees: number;
    winRate: number;
    maxDrawdown: number;
    sharpeRatio: number;
    symbolStats: Record<string, SymbolStats>;
    equityCurve: EquityPoint[];
}
