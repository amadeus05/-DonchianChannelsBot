import { Candle } from '../types';
import { HTFAggregator } from './HTFAggregator';

export interface HTFTrendResult {
    trend: 'UP' | 'DOWN' | 'NEUTRAL';
    maValue: number;
    timestamp: number;
}

/**
 * HTFTrendFilter - Trend detection on HTF using stream processing.
 */
export class HTFTrendFilter {
    private aggregator: HTFAggregator;
    private htfHistory: number[] = [];
    private readonly maPeriod: number;
    private currentTrend: 'UP' | 'DOWN' | 'NEUTRAL' = 'NEUTRAL';
    private lastMa: number = 0;
    private htfLastTimestamp: number = 0;
    private lastResult: HTFTrendResult | null = null;

    constructor(htfTimeframeMs: number = 3600000, maPeriod: number = 20) {
        this.aggregator = new HTFAggregator(htfTimeframeMs);
        this.maPeriod = maPeriod;
    }

    /**
     * Updates trend based on a new LTF candle.
     * Ensures lookahead protection: Trend only updates when an HTF bar closes.
     */
    update(ltfCandle: Candle): HTFTrendResult {
        const closedHtf = this.aggregator.update(ltfCandle);

        if (closedHtf) {
            this.htfLastTimestamp = closedHtf.timestamp;
            this.htfHistory.push(closedHtf.close);
            if (this.htfHistory.length > this.maPeriod) {
                this.htfHistory.shift();
            }

            if (this.htfHistory.length === this.maPeriod) {
                this.lastMa = this.htfHistory.reduce((a, b) => a + b, 0) / this.maPeriod;
                const lastClose = closedHtf.close;

                if (lastClose > this.lastMa) this.currentTrend = 'UP';
                else if (lastClose < this.lastMa) this.currentTrend = 'DOWN';
                else this.currentTrend = 'NEUTRAL';
            }
        }

        this.lastResult = {
            trend: this.currentTrend,
            maValue: this.lastMa,
            timestamp: this.htfLastTimestamp || ltfCandle.timestamp
        };

        return this.lastResult;
    }

    /**
     * Returns the last calculated trend without updating state.
     */
    last(): HTFTrendResult {
        return this.lastResult || {
            trend: 'NEUTRAL',
            maValue: 0,
            timestamp: 0
        };
    }
}
