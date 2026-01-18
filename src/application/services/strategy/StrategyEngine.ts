import { StrategyContext } from '../../../domain/types';

export interface StrategyDecision {
    action: 'OPEN_LONG' | 'OPEN_SHORT' | 'CLOSE' | 'FLIP_TO_LONG' | 'FLIP_TO_SHORT' | 'HOLD';
    timestamp: number;
    price: number;
    reason?: string;
}

/**
 * StrategyEngine - Orchestrates the trading logic for both entries and exits.
 */
export class StrategyEngine {
    /**
     * Evaluates the current market state and decides on a strategy action.
     * 
     * @param context The consolidated market/indicator state.
     * @returns A strategy decision.
     */
    evaluate(context: StrategyContext): StrategyDecision {
        const { currentCandle, indicators, position } = context;

        // 1. Prepare potential Entry Signals
        const isUpperBreakout = currentCandle.close > indicators.donchian.upper;
        const isLowerBreakout = currentCandle.close < indicators.donchian.lower;
        const lwtiLong = indicators.lwti !== null && indicators.lwti > 50;
        const lwtiShort = indicators.lwti !== null && indicators.lwti < 50;
        const htfUp = indicators.htfTrend.trend === 'UP';
        const htfDown = indicators.htfTrend.trend === 'DOWN';
        const volumeOk = indicators.volume.isSpiked;

        const longSignal = isUpperBreakout && lwtiLong && htfUp && volumeOk === true;
        const shortSignal = isLowerBreakout && lwtiShort && htfDown && volumeOk === true;

        // 2. Handle Existing Position
        if (position) {
            if (position.side === 'LONG') {
                // FLIP Check: Reverse to Short if short conditions met
                if (shortSignal) return { action: 'FLIP_TO_SHORT', timestamp: currentCandle.timestamp, price: currentCandle.close, reason: 'FLIP' };

                // EXIT Check: Stop Loss (Opposite Donchian)
                if (currentCandle.close < indicators.donchian.lower) {
                    return { action: 'CLOSE', timestamp: currentCandle.timestamp, price: currentCandle.close, reason: 'DONCHIAN_SL' };
                }

                // EXIT Check: Fixed TP logic (Example: 2x risk or fixed target - placeholder logic can be added here)
            } else {
                // FLIP Check: Reverse to Long if long conditions met
                if (longSignal) return { action: 'FLIP_TO_LONG', timestamp: currentCandle.timestamp, price: currentCandle.close, reason: 'FLIP' };

                // EXIT Check: Stop Loss (Opposite Donchian)
                if (currentCandle.close > indicators.donchian.upper) {
                    return { action: 'CLOSE', timestamp: currentCandle.timestamp, price: currentCandle.close, reason: 'DONCHIAN_SL' };
                }
            }

            return { action: 'HOLD', timestamp: currentCandle.timestamp, price: currentCandle.close };
        }

        // 3. Evaluate New Entries
        if (longSignal) {
            return { action: 'OPEN_LONG', timestamp: currentCandle.timestamp, price: currentCandle.close, reason: 'ENTRY' };
        }

        if (shortSignal) {
            return { action: 'OPEN_SHORT', timestamp: currentCandle.timestamp, price: currentCandle.close, reason: 'ENTRY' };
        }

        return { action: 'HOLD', timestamp: currentCandle.timestamp, price: currentCandle.close };
    }
}
