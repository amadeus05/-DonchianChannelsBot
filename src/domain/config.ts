/**
 * Unified Configuration System for the Trading Bot
 */

export interface IndicatorConfig {
    lwti: {
        period: number;
        smoothing: number;
    };
    htfTrend: {
        timeframe: string;
        timeframeMs: number;
        maPeriod: number;
    };
    volume: {
        period: number;
        multiplier: number;
    };
    supportResistance: {
        lookbackCandles: number;
        pivotLeftBars: number;
        pivotRightBars: number;
        zoneMergeThreshold: number;
        avoidanceDistance: number;
    };
}

export interface ExecutionConfig {
    commission: number; // e.g. 0.0004 (0.04%)
    slippage: number;   // e.g. 0.0002 (0.02%)
}

export interface RiskConfig {
    initialBalance: number;
    riskPerTradePercent: number;
    defaultLeverage: number;
    rewardToRiskRatio: number;
}

export interface BacktestConfig {
    startDate: string; // 'YYYY-MM-DD HH:mm:ss'
    endDate: string;
    warmupCandles: number;
    logTradeEvents: boolean;
    verboseTrades: boolean;
    requirePullbackEntry: boolean;
    exportSignalDataset: boolean;
}

export interface AppConfig {
    symbols: string[];
    timeframe: string;
    indicators: IndicatorConfig;
    execution: ExecutionConfig;
    risk: RiskConfig;
    backtest: BacktestConfig;
}

/**
 * DEFAULT CONFIGURATION
 * Can be overridden by environment variables or database settings.
 */
export const DEFAULT_CONFIG: AppConfig = {
    symbols: [
        'BTCUSDT',
        'ETHUSDT', 
        'BNBUSDT', 
        'SOLUSDT',
        'ATOMUSDT',
        'SUIUSDT',
    ],
    timeframe: '5m',
    indicators: {
        lwti: {
            period: 25,
            smoothing: 20
        },
        htfTrend: {
            timeframe: '1h',
            timeframeMs: 3600000,
            maPeriod: 20
        },
        volume: {
            period: 30,
            multiplier: 1.3
        },
        supportResistance: {
            lookbackCandles: 2400, // 100 days @ 1h
            pivotLeftBars: 10,
            pivotRightBars: 10,
            zoneMergeThreshold: 0.005, // 0.5%
            avoidanceDistance: 0.003   // 0.3%
        }
    },
    execution: {
        commission: 0.0004,
        slippage: 0.0002
    },
    risk: {
        initialBalance: 100,
        riskPerTradePercent: 1.0,
        defaultLeverage: 3,
        rewardToRiskRatio: 2
    },
    backtest: {
        startDate: '2025-01-01 00:00:00',
        endDate: '2026-01-01 23:59:59',
        warmupCandles: 200,
        logTradeEvents: true,
        verboseTrades: false,
        requirePullbackEntry: false,
        exportSignalDataset: true
    }
};
