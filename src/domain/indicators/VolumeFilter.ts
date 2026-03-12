import { Candle } from '../types';

/**
 * VolumeFilter - Simple comparison against SMA.
 * Logic: Is current volume > moving average of volume.
 */
export class VolumeFilter {
    private volumes: number[] = [];
    private sum: number = 0;
    private lastVolume: number | null = null;

    constructor(private period: number) { }

    update(candle: Candle) {
        if (!candle.isClosed) return;

        this.lastVolume = candle.volume;

        this.volumes.push(candle.volume);
        this.sum += candle.volume;

        if (this.volumes.length > this.period) {
            const removed = this.volumes.shift()!;
            this.sum -= removed;
        }
    }

    /**
     * Returns true if current volume is above the simple moving average.
     */
    isHighVolume(): boolean {
        if (this.volumes.length <= this.period || this.lastVolume === null) return false;

        const historicalSum = this.sum - this.lastVolume;
        const sma = historicalSum / this.period;

        return this.lastVolume > sma;
    }

    /**
     * Compatibility shim for old logic if needed.
     */
    isSpike(): boolean {
        return this.isHighVolume();
    }

    getRatio(candle: Candle): number | null {
        if (this.volumes.length <= this.period || this.lastVolume === null) return null;

        const historicalSum = this.sum - this.lastVolume;
        const sma = historicalSum / this.period;

        return sma === 0 ? null : candle.volume / sma;
    }
}
