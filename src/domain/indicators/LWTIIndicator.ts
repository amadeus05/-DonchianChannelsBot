import { Candle } from '../types';

/**
 * LWTIIndicator - Lagged Weighted Trending Indicator
 * 
 * DESIGN RATIONALE:
 * This indicator is designed for high-fidelity backtesting and live trading.
 * 1. STATEFUL: It maintains internal buffers for incremental calculation.
 * 2. NO LOOKAHEAD: The update() method only accepts CLOSED candles. Calculations for a candle i 
 *    never reference future data (i+n).
 * 3. NO REPAINT: Once a value is calculated for a closed candle, it remains immutable.
 */
export class LWTIIndicator {
    private readonly period: number;
    private readonly smoothing: number;

    private prevCandle: Candle | null = null;
    private rawLWTIBuffer: number[] = [];
    private lwtiBuffer: number[] = [];
    private lastValue: number | null = null;

    constructor(period: number = 25, smoothing: number = 8) {
        this.period = period;
        this.smoothing = smoothing;
    }

    /**
     * Processes a newly closed candle and returns the indicator value.
     * 
     * PROTECTION AGAINST LOOKAHEAD:
     * By only calling this on closed candles, we ensure the trading logic at time T 
     * only sees indicator values derived from bars closed at or before T-1.
     * 
     * @param candle The latest closed candle
     * @returns The smoothed LWTI value or null if insufficient data
     */
    update(candle: Candle): number | null {
        // SYSTEM ARCHITECT NOTE: Mandatory check. Processing unclosed candles 
        // leads to lookahead bias and divergent backtest/live results.
        if (!candle.isClosed) return null;

        if (!this.prevCandle) {
            this.prevCandle = { ...candle };
            return null;
        }

        // 1. priceChange = close[i] - close[i-1]
        const priceChange = candle.close - this.prevCandle.close;

        // 2. trueRange = high[i] - low[i]
        // Note: Per user request, strictly High - Low without ATR components.
        const trueRange = candle.high - candle.low;

        // 3. rawLWTI = priceChange / trueRange
        // Zero-check to prevent Infinity
        const rawLWTI = trueRange === 0 ? 0 : priceChange / trueRange;
        this.rawLWTIBuffer.push(rawLWTI);

        // Keep buffers lean
        if (this.rawLWTIBuffer.length > this.period) {
            this.rawLWTIBuffer.shift();
        }

        // 4. LWTI = SMA(rawLWTI, period=25)
        if (this.rawLWTIBuffer.length < this.period) {
            this.prevCandle = { ...candle };
            return null;
        }

        const currentLWTI = this.calculateSMA(this.rawLWTIBuffer);
        this.lwtiBuffer.push(currentLWTI);

        if (this.lwtiBuffer.length > this.smoothing) {
            this.lwtiBuffer.shift();
        }

        // Update prevCandle for the next iteration
        this.prevCandle = { ...candle };

        // 5. Smoothed LWTI = SMA(LWTI, smoothing=8)
        if (this.lwtiBuffer.length < this.smoothing) {
            return null;
        }

        this.lastValue = this.calculateSMA(this.lwtiBuffer);
        return this.lastValue;
    }

    /**
     * Returns the last calculated value without updating state.
     */
    last(): number | null {
        return this.lastValue;
    }

    /**
     * Simple Moving Average helper.
     * Uses the last N elements of the provided buffer.
     */
    private calculateSMA(buffer: number[]): number {
        const sum = buffer.reduce((acc, val) => acc + val, 0);
        return sum / buffer.length;
    }
}
