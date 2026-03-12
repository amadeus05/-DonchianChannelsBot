import { Candle } from '../types';

export class RSIIndicator {
    private readonly period: number;
    private gains: number[] = [];
    private losses: number[] = [];

    private avgGain: number = 0;
    private avgLoss: number = 0;
    private prevClose: number | null = null;
    private lastRsi: number | null = null;
    private isInitialized: boolean = false;

    constructor(period: number = 14) {
        this.period = period;
    }

    update(candle: Candle): number | null {
        if (!candle.isClosed) return null;

        const close = candle.close;

        if (this.prevClose === null) {
            this.prevClose = close;
            return null;
        }

        const change = close - this.prevClose;
        this.prevClose = close;

        let gain = 0;
        let loss = 0;

        if (change > 0) gain = change;
        else loss = Math.abs(change);

        if (!this.isInitialized) {
            // Initial accumulation phase
            this.gains.push(gain);
            this.losses.push(loss);

            if (this.gains.length === this.period) {
                // Calculate initial SMA
                this.avgGain = this.gains.reduce((a, b) => a + b, 0) / this.period;
                this.avgLoss = this.losses.reduce((a, b) => a + b, 0) / this.period;
                this.isInitialized = true;
                return this.calculateRSI();
            }
            return null;
        }

        // Wilder's Smoothing Method
        this.avgGain = ((this.avgGain * (this.period - 1)) + gain) / this.period;
        this.avgLoss = ((this.avgLoss * (this.period - 1)) + loss) / this.period;

        return this.calculateRSI();
    }

    private calculateRSI(): number {
        if (this.avgGain === 0 && this.avgLoss === 0) {
            this.lastRsi = 50;
            return this.lastRsi;
        }

        if (this.avgLoss === 0) {
            this.lastRsi = 100;
        } else {
            const rs = this.avgGain / this.avgLoss;
            this.lastRsi = 100 - (100 / (1 + rs));
        }
        return this.lastRsi;
    }

    last(): number | null {
        return this.lastRsi;
    }
}
