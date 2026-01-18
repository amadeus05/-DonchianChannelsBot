import { Candle } from '../types';

/**
 * VolumeFilter - Spikes detection for breakout strategies.
 * 
 * DESIGN RATIONALE:
 * 1. STATEFUL: Maintains a rolling buffer of volume to optimize SMA calculation.
 * 2. NO LOOKAHEAD: The average volume (SMA) is calculated strictly using 
 *    PRIOR bars [i-period ... i-1]. The current bar's volume is then 
 *    compared against this historical baseline.
 * 3. EFFICIENCY: Avoids array re-summing by using a rolling sum technique.
 */
export class VolumeFilter {
    private readonly period: number;
    private readonly multiplier: number;

    private volumeBuffer: number[] = [];
    private rollingSum: number = 0;
    private lastSpike: boolean | null = null;

    constructor(period: number = 20, multiplier: number = 1.3) {
        this.period = period;
        this.multiplier = multiplier;
    }

    /**
     * Processes a newly closed candle and returns whether it is a volume spike.
     * 
     * PROTECTION AGAINST LOOKAHEAD:
     * We only compare the current candle's volume to the average of the PREVIOUS candles.
     * The current candle's volume is added to the rolling average ONLY AFTER 
     * the comparison is done and the indicator value for this timestamp is returned.
     * 
     * @param candle The latest closed candle
     * @returns Boolean indicating a spike, or null if insufficient data
     */
    update(candle: Candle): boolean | null {
        // SYSTEM ARCHITECT NOTE: Volume is only final when the candle is closed.
        // Comparing evolving volume to historical SMA creates unstable signals.
        if (!candle.isClosed) return null;

        const currentVolume = candle.volume;

        // We can only provide a filter if we have a full 'period' of HISTORICAL volume
        if (this.volumeBuffer.length < this.period) {
            // Warmup phase: simply collect volume data
            this.pushVolume(currentVolume);
            return null;
        }

        // 1. Calculate avgVolume from PREVIOUS bars [i-period ... i-1]
        const avgVolume = this.rollingSum / this.period;

        // 2. Perform comparison (the core "fair" logic)
        const isSpiked = currentVolume >= avgVolume * this.multiplier;

        // 3. Update buffer for the NEXT bar's calculation
        this.updateRollingBuffer(currentVolume);

        this.lastSpike = isSpiked;
        return isSpiked;
    }

    /**
     * Returns the last detected spike status.
     */
    isSpike(): boolean | null {
        return this.lastSpike;
    }

    /**
     * Initial buffer population during warmup.
     */
    private pushVolume(volume: number) {
        this.volumeBuffer.push(volume);
        this.rollingSum += volume;
    }

    /**
     * Slides the window forward for the next update.
     */
    private updateRollingBuffer(newVolume: number) {
        const oldestVolume = this.volumeBuffer.shift()!;
        this.rollingSum = this.rollingSum - oldestVolume + newVolume;
        this.volumeBuffer.push(newVolume);
    }

    /**
     * Returns current metric ratio for logging/analysis.
     */
    public getRatio(candle: Candle): number | null {
        if (this.volumeBuffer.length < this.period) return null;
        const avgVolume = this.rollingSum / this.period;
        return avgVolume > 0 ? candle.volume / avgVolume : 0;
    }
}
