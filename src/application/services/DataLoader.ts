import { IDatabaseService, IExchangeService } from '../../domain/interfaces';
import { Candle } from '../../domain/types';

export class DataLoader {
    constructor(
        private readonly db: IDatabaseService,
        private readonly exchange: IExchangeService
    ) { }

    /**
     * Loads candles for a symbol/timeframe, ensuring they are available in SQLite.
     * 
     * @param symbol Trading symbol (e.g., BTCUSDT)
     * @param timeframe Timeframe (e.g., 1m, 1h)
     * @param startTime Start timestamp in ms
     * @param endTime End timestamp in ms (default: now)
     * @param warmupCandles Number of extra candles to load before startTime for indicators
     * @param targetTable Table to save data to (candles or aggregated_candles)
     */
    async syncCandles(
        symbol: string,
        timeframe: string,
        startTime: number,
        endTime: number,
        warmupCandles: number = 0,
        targetTable: string = 'candles'
    ): Promise<Candle[]> {
        const timeframeMs = this.parseTimeframe(timeframe);
        const fetchStartTime = startTime - (warmupCandles * timeframeMs);

        let cursor = fetchStartTime;
        const lastCached = this.db.getLastCandleTimestamp(symbol, timeframe, targetTable);

        // Optimization: If cache has data beyond fetchStartTime, start from there
        if (lastCached && lastCached >= fetchStartTime) {
            cursor = lastCached + timeframeMs;
        }

        while (cursor < endTime - timeframeMs) {
            console.log(`[DataLoader] Syncing ${symbol} ${timeframe} from ${new Date(cursor).toISOString()}...`);

            const fetched = await this.exchange.fetchCandles(symbol, timeframe, cursor, 1000);
            if (fetched.length === 0) break;

            // Gap Detection
            if (fetched[0].timestamp > cursor) {
                const gapSize = Math.floor((fetched[0].timestamp - cursor) / timeframeMs);
                console.warn(`[DataLoader] GAP DETECTED in ${symbol}: ${gapSize} candles missing at ${new Date(cursor).toISOString()}`);
            }

            this.db.saveCandles(symbol, timeframe, fetched, targetTable);

            // Advance cursor
            cursor = fetched[fetched.length - 1].timestamp + timeframeMs;

            // Anti-rate limit delay
            await new Promise(resolve => setTimeout(resolve, 150));
        }

        // Return the full range from DB
        return this.db.getCandles(symbol, timeframe, fetchStartTime, endTime, targetTable);
    }

    private parseTimeframe(tf: string): number {
        const unit = tf.slice(-1);
        const value = parseInt(tf.slice(0, -1));
        const multipliers: Record<string, number> = {
            'm': 60 * 1000,
            'h': 60 * 60 * 1000,
            'd': 24 * 60 * 60 * 1000,
            'w': 7 * 24 * 60 * 60 * 1000
        };
        return value * (multipliers[unit] ?? 60 * 1000);
    }
}
