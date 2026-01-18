import { Candle } from '../types';

/**
 * HTFAggregator - Stateful Higher Time Frame Aggregator
 * 
 * DESIGN RATIONALE:
 * 1. REAL-TIME READY: Processes candles one by one (stream processing).
 * 2. NO LOOKAHEAD: A 1h candle is only considered closed when an LTF candle 
 *    from the NEXT hour arrives. This guarantees that all data for the hour 
 *    is final and immutable.
 * 3. ZERO REPAINT: Once update() returns an HTF candle, it will never change.
 */
export class HTFAggregator {
    private readonly htfTimeframeMs: number;
    private currentAgg: Candle | null = null;

    constructor(htfTimeframeMs: number = 3600000) { // Default 1h
        this.htfTimeframeMs = htfTimeframeMs;
    }

    /**
     * Processes a single LTF candle and returns a closed HTF candle if applicable.
     * 
     * @param candleLTF The latest closed LTF candle (e.g. 5m)
     * @returns Closed HTF candle or null if still aggregating
     */
    update(candleLTF: Candle): Candle | null {
        // SYSTEM ARCHITECT NOTE: We only aggregate confirmed LTF bars.
        // This ensures that the generated HTF bars are also based on stable data.
        if (!candleLTF.isClosed) return null;

        const htfStart = Math.floor(candleLTF.timestamp / this.htfTimeframeMs) * this.htfTimeframeMs;
        const nextHtfOpen = htfStart + this.htfTimeframeMs;

        let closedHtf: Candle | null = null;

        // LOOKAHEAD PROTECTION:
        // If we have an active aggregation and the new candle belongs to a NEW period,
        // the previous period is now definitively closed.
        if (this.currentAgg && this.currentAgg.timestamp < htfStart) {
            // PERMITTED CLOSURE: next_htf_open <= candleLTF.timestamp
            // Since htfStart is the beginning of the current LTF candle's hour group,
            // and currentAgg.timestamp is the beginning of the PREVIOUS group,
            // this condition is implicitly met.
            closedHtf = { ...this.currentAgg, isClosed: true };
            this.currentAgg = null;
        }

        // Update or start new aggregation
        if (!this.currentAgg) {
            this.currentAgg = {
                timestamp: htfStart,
                open: candleLTF.open,
                high: candleLTF.high,
                low: candleLTF.low,
                close: candleLTF.close,
                volume: candleLTF.volume,
                isClosed: false // Still aggregating
            };
        } else {
            // Aggregate data into the current (open) 1h candle
            this.currentAgg.high = Math.max(this.currentAgg.high, candleLTF.high);
            this.currentAgg.low = Math.min(this.currentAgg.low, candleLTF.low);
            this.currentAgg.close = candleLTF.close;
            this.currentAgg.volume += candleLTF.volume;
        }

        return closedHtf;
    }
}
