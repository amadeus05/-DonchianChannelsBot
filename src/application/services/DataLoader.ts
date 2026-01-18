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
        endTime: number = Date.now(),
        warmupCandles: number = 0,
        targetTable: string = 'candles'
    ): Promise<Candle[]> {
        const timeframeMs = this.parseTimeframe(timeframe);
        const adjustedStart = startTime - (warmupCandles * timeframeMs);

        // 1. Check cached range
        const cached = this.db.getCandles(symbol, timeframe, adjustedStart, endTime, targetTable);
        const lastCached = this.db.getLastCandleTimestamp(symbol, timeframe, targetTable);

        let fetchStart = adjustedStart;
        if (lastCached && lastCached >= adjustedStart) {
            fetchStart = lastCached + timeframeMs;
        }

        if (fetchStart < endTime - timeframeMs) {
            console.log(`[DataLoader] Syncing ${symbol} ${timeframe} to ${targetTable} from ${new Date(fetchStart).toISOString()}...`);

            let currentStart = fetchStart;
            while (currentStart < endTime) {
                const fetched = await this.exchange.fetchCandles(symbol, timeframe, currentStart);
                if (fetched.length === 0) break;

                if (fetched.length > 0) {
                    this.db.saveCandles(symbol, timeframe, fetched, targetTable);
                }
                currentStart = fetched[fetched.length - 1].timestamp + timeframeMs;

                // Anti-rate limit delay
                await new Promise(resolve => setTimeout(resolve, 100));
            }
        }

        return this.db.getCandles(symbol, timeframe, adjustedStart, endTime, targetTable);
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
