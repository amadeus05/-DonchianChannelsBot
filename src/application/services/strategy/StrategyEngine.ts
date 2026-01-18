import { StrategyContext } from '../../../domain/types';

export interface StrategyDecision {
    action: 'OPEN_LONG' | 'OPEN_SHORT' | 'CLOSE' | 'FLIP_TO_LONG' | 'FLIP_TO_SHORT' | 'HOLD';
    timestamp: number;
    price: number;
    stopLossPrice?: number;
    takeProfitPrice?: number;
    reason?: string;
    indicators?: {
        isBullish: boolean;
        lwti: number | null;
        volStatus: string;
    };
}

/**
 * StrategyEngine - Optimized for Larry Williams Donchian Strategy.
 */
export class StrategyEngine {
    /**
     * Evaluates the current market state based on:
     * 1. Donchian Breakout (96)
     * 2. LWTI (25,20) > 50 or < 50
     * 3. Candle Color (Bullish/Bearish)
     * 4. Volume > SMA(30)
     */
    evaluate(context: StrategyContext): StrategyDecision {
        const { currentCandle, indicators, position } = context;
        const { donchian, lwti, volume } = indicators;

        // Condition 1: Candle Color
        const isBullish = currentCandle.close > currentCandle.open;
        const isBearish = currentCandle.close < currentCandle.open;

        // Condition 2: LWTI Confluence
        const lwtiLong = lwti !== null && lwti > 50;
        const lwtiShort = lwti !== null && lwti < 50;

        // Condition 3: Volume Spike (Above average)
        const highVolume = volume.isSpiked || false; // Using isSpiked which now maps to isHighVolume

        // Rule: Entry on breakout + color + lwti + vol
        let longSignal = currentCandle.close >= donchian.upper && isBullish && lwtiLong && highVolume;
        let shortSignal = currentCandle.close <= donchian.lower && isBearish && lwtiShort && highVolume;

        // Condition 4: Support & Resistance Filters
        if (indicators.nearestLevels) {
            const { resistance, support } = indicators.nearestLevels;
            const avoidanceDist = 0.003; // Default 0.3% - we can get this from config via context if we pass it

            if (longSignal && resistance) {
                const distToRes = (resistance - currentCandle.close) / currentCandle.close;
                if (distToRes < avoidanceDist) {
                    longSignal = false; // Blocked by resistance
                }
            }

            if (shortSignal && support) {
                const distToSup = (currentCandle.close - support) / currentCandle.close;
                if (distToSup < avoidanceDist) {
                    shortSignal = false; // Blocked by support
                }
            }
        }

        // Handle Exit logic for existing position (Dynamic SL is handled by Engine loop, but we decide FLIP here)
        if (position) {
            if (position.side === 'LONG') {
                if (shortSignal) return this.createDecision('FLIP_TO_SHORT', context);

                // Manual SL/TP triggers are handled by BacktestEngine efficiently
            } else {
                if (longSignal) return this.createDecision('FLIP_TO_LONG', context);
            }
            return { action: 'HOLD', timestamp: currentCandle.timestamp, price: currentCandle.close };
        }

        // New Entries
        if (longSignal) return this.createDecision('OPEN_LONG', context);
        if (shortSignal) return this.createDecision('OPEN_SHORT', context);

        return { action: 'HOLD', timestamp: currentCandle.timestamp, price: currentCandle.close };
    }

    private createDecision(action: StrategyDecision['action'], context: StrategyContext): StrategyDecision {
        const { currentCandle, indicators } = context;
        const { donchian } = indicators;
        const entryPrice = currentCandle.close;

        let sl = 0;
        let tp = 0;

        if (action.includes('LONG')) {
            sl = donchian.middle;
            const risk = entryPrice - sl;
            tp = entryPrice + (risk * 2);
        } else if (action.includes('SHORT')) {
            sl = donchian.middle;
            const risk = sl - entryPrice;
            tp = entryPrice - (risk * 2);
        }

        return {
            action,
            timestamp: currentCandle.timestamp,
            price: entryPrice,
            stopLossPrice: sl,
            takeProfitPrice: tp,
            reason: action.includes('FLIP') ? 'REVERSE' : 'BREAKOUT_LARRY',
            indicators: {
                isBullish: currentCandle.close > currentCandle.open,
                lwti: indicators.lwti,
                volStatus: indicators.volume.isSpiked ? 'High' : 'Normal'
            }
        };
    }
}
