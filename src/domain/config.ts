/**
 * Unified Configuration System for the Trading Bot
 */

export interface IndicatorConfig {
    donchianPeriod: number;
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
}

export interface ExecutionConfig {
    commission: number; // e.g. 0.0004 (0.04%)
    slippage: number;   // e.g. 0.0002 (0.02%)
}

export interface RiskConfig {
    initialBalance: number;
    riskPerTradePercent: number;
    defaultLeverage: number;
}

export interface AppConfig {
    symbols: string[];
    timeframe: string;
    indicators: IndicatorConfig;
    execution: ExecutionConfig;
    risk: RiskConfig;
}

/**
 * DEFAULT CONFIGURATION
 * Can be overridden by environment variables or database settings.
 */
export const DEFAULT_CONFIG: AppConfig = {
    symbols: ['BTCUSDT', 'ETHUSDT', 'BNBUSDT', 'SOLUSDT'],
    timeframe: '5m',
    indicators: {
        donchianPeriod: 20,
        lwti: {
            period: 25,
            smoothing: 8
        },
        htfTrend: {
            timeframe: '1h',
            timeframeMs: 3600000,
            maPeriod: 20
        },
        volume: {
            period: 20,
            multiplier: 1.3
        }
    },
    execution: {
        commission: 0.0004,
        slippage: 0.0002
    },
    risk: {
        initialBalance: 10000,
        riskPerTradePercent: 1.0,
        defaultLeverage: 1
    }
};
