import { Candle } from '../types';

export interface DonchianResult {
    upper: number;
    lower: number;
    middle: number;
    timestamp: number;
}

export class DonchianChannel {
    /**
     * Calculates Donchian Channel for a series of candles.
     * 
     * @param candles Array of closed candles.
     * @param period Look-back period (N).
     * @returns Donchian results for each candle where calculation is possible.
     * 
     * Note: Per requirements, calculation for index 'i' uses candles from 'i-period' up to 'i-1'.
     */
    static calculate(candles: Candle[], period: number): DonchianResult[] {
        // SYSTEM ARCHITECT NOTE: Only candles with isClosed=true are permitted 
        // to ensure backtest/live consistency and zero lookahead.
        const closedCandles = candles.filter(c => c.isClosed);

        if (closedCandles.length <= period) {
            return [];
        }

        const results: DonchianResult[] = [];

        for (let i = period; i < closedCandles.length; i++) {
            const slice = closedCandles.slice(i - period, i);

            const highValues = slice.map(c => c.high);
            const lowValues = slice.map(c => c.low);

            const upper = Math.max(...highValues);
            const lower = Math.min(...lowValues);
            const middle = (upper + lower) / 2;

            results.push({
                upper,
                lower,
                middle,
                timestamp: closedCandles[i].timestamp
            });
        }

        return results;
    }

    /**
     * Calculates the Donchian Channel value for the latest breakout check.
     * LOOKAHEAD PROTECTION: Donchian(i) = max/min by [i-period ... i-1].
     * The last candle in the input array represents 'i' and is EXCLUDED from high/low.
     */
    static last(candles: Candle[], period: number): DonchianResult | null {
        const closed = candles.filter(c => c.isClosed);

        // We need at least 'period' PREVIOUS closed candles + the CURRENT one
        if (closed.length <= period) return null;

        // Take slice of the PREVIOUS bars [i-period ... i-1]
        // Slicing from (-period - 1) up to (-1) strictly excludes the last bar.
        const slice = closed.slice(-period - 1, -1);

        const upper = Math.max(...slice.map(c => c.high));
        const lower = Math.min(...slice.map(c => c.low));

        return {
            upper,
            lower,
            middle: (upper + lower) / 2,
            timestamp: closed[closed.length - 1].timestamp // Result valid for the current bar
        };
    }
}
