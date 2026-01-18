import { Candle } from '../types';

/**
 * VolumeFilter - Simple comparison against SMA.
 * Logic: Is current volume > moving average of volume.
 */
export class VolumeFilter {
    private volumes: number[] = [];
    private sum: number = 0;

    constructor(private period: number) { }

    update(candle: Candle) {
        if (!candle.isClosed) return;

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
        if (this.volumes.length < this.period) return false;

        const sma = this.sum / this.period;
        const current = this.volumes[this.volumes.length - 1];

        return current > sma;
    }

    /**
     * Compatibility shim for old logic if needed.
     */
    isSpike(): boolean {
        return this.isHighVolume();
    }

    getRatio(candle: Candle): number | null {
        if (this.volumes.length < this.period) return null;
        const sma = this.sum / this.period;
        return candle.volume / sma;
    }
}
