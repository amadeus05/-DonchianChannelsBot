import { StrategyContext, ImpulsePhase, Candle } from '../../../domain/types';
import { calculateRiskLevels } from '../../../domain/indicators/QuantIndicators';

export interface StrategyDecision {
    action: 'OPEN_LONG' | 'OPEN_SHORT' | 'CLOSE' | 'FLIP_TO_LONG' | 'FLIP_TO_SHORT' | 'HOLD';
    timestamp: number;
    price: number;
    stopLossPrice?: number;
    takeProfitPrice?: number;
    impulseCandle?: Candle;
    reason?: string;
    indicators?: {
        isBullish: boolean;
        volStatus: string;
    };
}

/**
 * StrategyEngine - Optimized Quantitative Strategy.
 */
export class StrategyEngine {
    constructor(private readonly rewardToRiskRatio: number = 2.5) { }

    /**
     * Evaluates the current market state based on:
     * 1. HTF Market Filter (1h)
     * 2. 15m Compression Filter
     * 3. 15m Impulse Condition (BB/ATR/Volume)
     * 4. Trend Strength (ADX)
     */
    evaluate(context: StrategyContext): StrategyDecision {
        const { currentCandle, indicators, position } = context;
        const { atr, bb, adx, volSMA, htfTradable, isCompression, impulse, htfTrend } = indicators;

        // Ensure we have enough data
        if (!atr || !bb || !adx || !volSMA) {
            return { action: 'HOLD', timestamp: currentCandle.timestamp, price: currentCandle.close };
        }

        /**
         * STRICT EVALUATION ORDER:
         * 1. Check frequency constraint
         * 2. HTF Filter (1h)
         * 3. Compression Filter (15m)
         * 4. Impulse Validation
         * 5. Exit Management
         */

        // 1. HTF Filter (1h)
        const canTradeHTF = htfTradable;
        const trendAllowsLong = htfTrend.trend === 'UP';
        const trendAllowsShort = htfTrend.trend === 'DOWN';

        // 2. Compression Check (15m)
        const isSqueezed = isCompression;

        // 3. Impulse Validation (15m Breakout)
        // Entry ONLY if HTF permits, the directional trend does not contradict, and the market is not compressed.
        const longSignal = !position && canTradeHTF && trendAllowsLong && !isSqueezed && impulse === ImpulsePhase.LONG;
        const shortSignal = !position && canTradeHTF && trendAllowsShort && !isSqueezed && impulse === ImpulsePhase.SHORT;

        // 4. Exit Management
        if (position) {
            const oppositeImpulseLong = !isSqueezed && impulse === ImpulsePhase.SHORT && trendAllowsShort;
            const oppositeImpulseShort = !isSqueezed && impulse === ImpulsePhase.LONG && trendAllowsLong;
            const longRegimeBroken = htfTrend.trend === 'DOWN' && currentCandle.close < bb.middle;
            const shortRegimeBroken = htfTrend.trend === 'UP' && currentCandle.close > bb.middle;

            if (position.side === 'LONG' && (oppositeImpulseLong || longRegimeBroken)) {
                return { action: 'CLOSE', timestamp: currentCandle.timestamp, price: currentCandle.close, reason: 'EXIT_BB_OR_TREND' };
            }
            if (position.side === 'SHORT' && (oppositeImpulseShort || shortRegimeBroken)) {
                return { action: 'CLOSE', timestamp: currentCandle.timestamp, price: currentCandle.close, reason: 'EXIT_BB_OR_TREND' };
            }
        }

        if (longSignal) return this.createDecision('OPEN_LONG', context);
        if (shortSignal) return this.createDecision('OPEN_SHORT', context);

        return { action: 'HOLD', timestamp: currentCandle.timestamp, price: currentCandle.close };
    }

    private createDecision(action: StrategyDecision['action'], context: StrategyContext): StrategyDecision {
        const { currentCandle, indicators } = context;
        const entryPrice = currentCandle.close;
        const { atr } = indicators;

        let sl = 0;
        let tp = 0;

        // Use the same robust logic as the engine for initial estimate
        if (atr) {
            const side = action.includes('LONG') ? 'LONG' : 'SHORT';
            const risk = calculateRiskLevels(entryPrice, side, currentCandle, atr, this.rewardToRiskRatio);
            sl = risk.stopLoss;
            tp = risk.takeProfit;
        }

        return {
            action,
            timestamp: currentCandle.timestamp,
            price: entryPrice,
            stopLossPrice: sl,
            takeProfitPrice: tp,
            impulseCandle: currentCandle,
            reason: action.includes('FLIP') ? 'REVERSE' : 'IMPULSE_BREAKOUT',
            indicators: {
                isBullish: currentCandle.close > currentCandle.open,
                volStatus: indicators.volume.isSpiked ? 'High' : 'Normal'
            }
        };
    }
}
