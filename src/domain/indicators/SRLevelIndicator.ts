import { Candle } from '../types';

export interface SRZone {
    price: number;
    type: 'SUPPORT' | 'RESISTANCE';
    strength: number;
    hits: number;
    lastHit: number;
}

/**
 * SRLevelIndicator - Streaming Support & Resistance Analyzer.
 * Identifies fractal pivots and clusters them into zones.
 */
export class SRLevelIndicator {
    private candles: Candle[] = [];
    private zones: SRZone[] = [];

    constructor(
        private lookback: number,
        private pivotLeft: number,
        private pivotRight: number,
        private mergeThreshold: number
    ) { }

    /**
     * Updates the indicator with a new closed 1H candle.
     */
    update(candle: Candle) {
        if (!candle.isClosed) return;

        this.candles.push(candle);
        if (this.candles.length > this.lookback) {
            this.candles.shift();
        }

        this.recalculateZones();
    }

    /**
     * Recalculates all zones from the current buffer.
     */
    private recalculateZones() {
        const pivots: { price: number, type: 'SUPPORT' | 'RESISTANCE', time: number }[] = [];

        // 1. Find Fractal Pivots
        for (let i = this.pivotLeft; i < this.candles.length - this.pivotRight; i++) {
            const current = this.candles[i];

            // Peak (Resistance)
            let isPeak = true;
            for (let j = 1; j <= this.pivotLeft; j++) if (this.candles[i - j].high >= current.high) isPeak = false;
            for (let j = 1; j <= this.pivotRight; j++) if (this.candles[i + j].high > current.high) isPeak = false;

            if (isPeak) {
                pivots.push({ price: current.high, type: 'RESISTANCE', time: current.timestamp });
            }

            // Trough (Support)
            let isTrough = true;
            for (let j = 1; j <= this.pivotLeft; j++) if (this.candles[i - j].low <= current.low) isTrough = false;
            for (let j = 1; j <= this.pivotRight; j++) if (this.candles[i + j].low < current.low) isTrough = false;

            if (isTrough) {
                pivots.push({ price: current.low, type: 'SUPPORT', time: current.timestamp });
            }
        }

        // 2. Cluster into Zones
        const newZones: SRZone[] = [];
        for (const pivot of pivots) {
            let found = false;
            for (const zone of newZones) {
                const diff = Math.abs(zone.price - pivot.price) / zone.price;
                if (diff <= this.mergeThreshold && zone.type === pivot.type) {
                    // Weighted average for price or just keep existing? Standard is often average
                    zone.price = (zone.price * zone.hits + pivot.price) / (zone.hits + 1);
                    zone.hits++;
                    zone.strength = zone.hits;
                    zone.lastHit = Math.max(zone.lastHit, pivot.time);
                    found = true;
                    break;
                }
            }
            if (!found) {
                newZones.push({
                    price: pivot.price,
                    type: pivot.type,
                    strength: 1,
                    hits: 1,
                    lastHit: pivot.time
                });
            }
        }

        this.zones = newZones;
    }

    /**
     * Returns nearest levels relative to current price.
     */
    getNearestLevels(currentPrice: number): { resistance: number | null, support: number | null } {
        let resistance: number | null = null;
        let support: number | null = null;
        let minResDiff = Infinity;
        let minSupDiff = Infinity;

        for (const zone of this.zones) {
            if (zone.price > currentPrice) {
                const diff = zone.price - currentPrice;
                if (diff < minResDiff) {
                    minResDiff = diff;
                    resistance = zone.price;
                }
            } else if (zone.price < currentPrice) {
                const diff = currentPrice - zone.price;
                if (diff < minSupDiff) {
                    minSupDiff = diff;
                    support = zone.price;
                }
            }
        }

        return { resistance, support };
    }

    getZones(): SRZone[] {
        return this.zones;
    }
}
