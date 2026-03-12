/**
 * Standard OHLCV Candle data
 */
export enum ImpulsePhase {
    LONG = 'LONG',
    SHORT = 'SHORT',
    NONE = 'NONE'
}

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
    history: Candle[];                // Full historical buffer. Only indices [0..historyEndIndex] are valid for the current step.
    historyEndIndex: number;          // Inclusive index of the last confirmed candle for this evaluation step.

    // Indicator States
    indicators: {
        atr: number | null;
        bb: { upper: number; middle: number; lower: number; width: number } | null;
        adx: number | null;
        volSMA: number | null;
        htfTradable: boolean;           // HTF Market Regime status (1h)
        isCompression: boolean;         // 15m Compression status
        impulse: ImpulsePhase;          // 15m Impulse status
        lwti: number | null;            // Smoothed LWTI value (legacy/optional)
        htfTrend: HTFTrendResult;       // 1h Trend (mapped to LTF timestamp)
        volume: {
            isSpiked: boolean | null;
            ratio: number;
        };
        nearestLevels?: { resistance: number | null, support: number | null };
    };

    // Trade State
    position: Position | null;        // Active trade info if exists
    hasTradedToday: boolean;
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

export interface SignalDatasetRow {
    signalId: string;
    symbol: string;
    side: 'LONG' | 'SHORT';
    status: 'PENDING' | 'EXECUTED' | 'CANCELLED' | 'REJECTED' | 'CLOSED';
    setupType: string;
    signalTimestamp: number;
    signalPrice: number;
    entryTimestamp: number | null;
    entryPrice: number | null;
    exitTimestamp: number | null;
    exitPrice: number | null;
    exitReason: string | null;
    htfTrend: 'UP' | 'DOWN' | 'NEUTRAL';
    htfTradable: boolean;
    isCompression: boolean;
    impulse: ImpulsePhase;
    atr: number | null;
    atrPct: number | null;
    adx: number | null;
    bbWidth: number | null;
    bbBreakDistanceAtr: number | null;
    volumeRatio: number;
    volumeSpike: boolean;
    bodyToAtr: number | null;
    supportDistancePct: number | null;
    resistanceDistancePct: number | null;
    stopPrice: number | null;
    takeProfitPrice: number | null;
    stopDistancePct: number | null;
    targetDistancePct: number | null;
    riskReward: number | null;
    balanceAtSignal: number;
    balanceBeforeEntry: number | null;
    quantity: number | null;
    fees: number | null;
    pnl: number | null;
    pnlPct: number | null;
    holdingBars: number | null;
    holdingMinutes: number | null;
    realizedR: number | null;
    rejectionReason: string | null;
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
    signalDataset: SignalDatasetRow[];
    finalBalance: number;
    totalPnl: number;
    totalFees: number;
    winRate: number;
    maxDrawdown: number;
    sharpeRatio: number;
    symbolStats: Record<string, SymbolStats>;
    equityCurve: EquityPoint[];
}
