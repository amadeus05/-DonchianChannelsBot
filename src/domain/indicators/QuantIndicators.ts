import { Candle, ImpulsePhase } from '../types';

/**
 * QuantIndicators - Deterministic, Backtest-friendly technical indicators.
 * 
 * LOOKAHEAD BIAS PROTECTION:
 * 1. Input: Array of CLOSED candles.
 * 2. Logic: The indicator value at index 'i' is calculated using ONLY candles[0] through candles[i].
 * 3. Atomic processing: Each step in the loop only knows about current and past indices.
 * 4. Determinism: No external state or non-deterministic functions (e.g. Math.random) are used.
 */

export interface BollingerBands {
    upper: number;
    middle: number;
    lower: number;
    width: number;
}

/**
 * ATR (Average True Range)
 * Measures market volatility. Higher value = higher volatility.
 * Standard Period: 14
 */
export function calculateATR(candles: Candle[], period: number = 14): (number | null)[] {
    const results: (number | null)[] = new Array(candles.length).fill(null);
    if (candles.length < period) return results;

    let trSum = 0;
    let prevATR = 0;

    for (let i = 0; i < candles.length; i++) {
        const current = candles[i];
        const prev = i > 0 ? candles[i - 1] : null;

        /**
         * True Range calculation (Current High/Low vs Previous Close)
         * Only uses current and previous candle (Zero Lookahead).
         */
        const tr1 = current.high - current.low;
        const tr2 = prev ? Math.abs(current.high - prev.close) : 0;
        const tr3 = prev ? Math.abs(current.low - prev.close) : 0;
        const tr = Math.max(tr1, tr2, tr3);

        if (i < period) {
            trSum += tr;
            if (i === period - 1) {
                // First ATR is the simple average of first 'period' TR values
                prevATR = trSum / period;
                results[i] = prevATR;
            }
        } else {
            /**
             * Wilder's Smoothing: (prevATR * (period - 1) + currentTR) / period
             * Maintains history weight without storing all past TRs.
             */
            prevATR = (prevATR * (period - 1) + tr) / period;
            results[i] = prevATR;
        }
    }

    return results;
}

/**
 * Bollinger Bands (BB)
 * Channels that expand/contract based on volatility (Standard Deviation).
 * Standard: period=20, stdDev=2
 */
export function calculateBB(candles: Candle[], period: number = 20, stdDevMult: number = 2): (BollingerBands | null)[] {
    const results: (BollingerBands | null)[] = new Array(candles.length).fill(null);
    if (candles.length < period) return results;

    for (let i = period - 1; i < candles.length; i++) {
        // Deterministic window selection [i-period+1, i]
        const slice = candles.slice(i - period + 1, i + 1);
        const prices = slice.map(c => c.close);

        const sum = prices.reduce((a, b) => a + b, 0);
        const mean = sum / period;

        const squareDiffs = prices.map(p => Math.pow(p - mean, 2));
        const variance = squareDiffs.reduce((a, b) => a + b, 0) / period;
        const stdDev = Math.sqrt(variance);

        const upper = mean + (stdDevMult * stdDev);
        const lower = mean - (stdDevMult * stdDev);

        results[i] = {
            upper,
            middle: mean,
            lower,
            width: (upper - lower) / mean
        };
    }

    return results;
}

/**
 * ADX (Average Directional Index)
 * Measures trend strength regardless of direction.
 * Standard Period: 14
 */
export function calculateADX(candles: Candle[], period: number = 14): (number | null)[] {
    const results: (number | null)[] = new Array(candles.length).fill(null);
    if (candles.length < period * 2) return results;

    const trs: number[] = new Array(candles.length).fill(0);
    const plusDMs: number[] = new Array(candles.length).fill(0);
    const minusDMs: number[] = new Array(candles.length).fill(0);

    // Initial pass for TR and DM (Directional Movement)
    for (let i = 1; i < candles.length; i++) {
        const curr = candles[i];
        const prev = candles[i - 1];

        trs[i] = Math.max(
            curr.high - curr.low,
            Math.abs(curr.high - prev.close),
            Math.abs(curr.low - prev.close)
        );

        const upMove = curr.high - prev.high;
        const downMove = prev.low - curr.low;

        plusDMs[i] = (upMove > downMove && upMove > 0) ? upMove : 0;
        minusDMs[i] = (downMove > upMove && downMove > 0) ? downMove : 0;
    }

    let smoothTR = 0;
    let smoothPlusDM = 0;
    let smoothMinusDM = 0;
    const dxValues: number[] = new Array(candles.length).fill(0);

    // Wilder initialization uses the first `period` directional moves, i.e. indices [1..period].
    for (let i = 1; i <= period; i++) {
        smoothTR += trs[i];
        smoothPlusDM += plusDMs[i];
        smoothMinusDM += minusDMs[i];
    }

    for (let i = period; i < candles.length; i++) {
        if (i > period) {
            smoothTR = smoothTR - (smoothTR / period) + trs[i];
            smoothPlusDM = smoothPlusDM - (smoothPlusDM / period) + plusDMs[i];
            smoothMinusDM = smoothMinusDM - (smoothMinusDM / period) + minusDMs[i];
        }

        const plusDI = smoothTR === 0 ? 0 : 100 * (smoothPlusDM / smoothTR);
        const minusDI = smoothTR === 0 ? 0 : 100 * (smoothMinusDM / smoothTR);
        const dx = 100 * (Math.abs(plusDI - minusDI) / (plusDI + minusDI || 1));
        dxValues[i] = dx;

        // ADX is the average of DX values over 'period'
        if (i >= period * 2 - 1) {
            if (i === period * 2 - 1) {
                let dxSum = 0;
                for (let j = period; j <= i; j++) dxSum += dxValues[j];
                results[i] = dxSum / period;
            } else {
                // Smoothing for the ADX itself
                results[i] = (results[i - 1]! * (period - 1) + dxValues[i]) / period;
            }
        }
    }

    return results;
}

/**
 * SMA of Volume (Simple Moving Average)
 * Smooths volume data to filter out noise.
 * Standard Period: 20
 */
export function calculateVolumeSMA(candles: Candle[], period: number = 20): (number | null)[] {
    const results: (number | null)[] = new Array(candles.length).fill(null);
    if (candles.length < period) return results;

    let runningSum = 0;

    for (let i = 0; i < candles.length; i++) {
        runningSum += candles[i].volume;

        if (i >= period) {
            // Remove the volume that is no longer in the window (Deterministic window)
            runningSum -= candles[i - period].volume;
        }

        if (i >= period - 1) {
            results[i] = runningSum / period;
        }
    }

    return results;
}
/**
 * isMarketTradable - HTF Market Regime Filter (1h)
 * 
 * CONDITIONS:
 * 1. ATR(14) / Close >= 0.002 (Minimum volatility)
 * 2. ADX(14) >= 18 (Sufficient trend strength)
 * 
 * LOOKAHEAD PROTECTION:
 * - Operates only on the PROVIDED array of closed candles.
 * - Decision is pinned to the LAST index of the calculated indicator arrays.
 */
export function isMarketTradable(htfCandles: Candle[]): boolean {
    if (htfCandles.length < 28) return false; // Minimum for ADX smoothing (14 * 2)

    const atrs = calculateATR(htfCandles, 14);
    const adxs = calculateADX(htfCandles, 14);

    const lastIdx = htfCandles.length - 1;
    const lastAtr = atrs[lastIdx];
    const lastAdx = adxs[lastIdx];
    const lastClose = htfCandles[lastIdx].close;

    if (lastAtr === null || lastAdx === null) return false;

    const volOk = (lastAtr / lastClose) >= 0.002;
    const trendOk = lastAdx >= 18;

    return volOk && trendOk;
}
/**
 * detectCompression - Market Phase Detector (15m)
 * 
 * CONDITIONS:
 * 1. BB Width(20) < SMA(BB Width, 50)
 * 2. ATR(14) decreasing for at least 10 consecutive closed candles.
 * 
 * LOOKAHEAD PROTECTION:
 * - Operates on the provided array of closed candles.
 * - Indices used are strictly i-1, i-2, ... i-10 relative to the last closed candle.
 */
export function detectCompression(candles: Candle[]): boolean {
    const bbPeriod = 20;
    const bbWidthSmaPeriod = 50;
    const atrPeriod = 14;
    const atrDecayCount = 10;

    // Minimum candles needed: Max(bbWidthSmaPeriod + bbPeriod, atrPeriod + atrDecayCount)
    // 50 + 20 = 70 needed for BB Width SMA(50)
    if (candles.length < bbWidthSmaPeriod + bbPeriod) return false;

    // 1. Calculate BB Widths
    const bbResults = calculateBB(candles, bbPeriod, 2);
    const bbWidths: number[] = bbResults
        .map(res => res?.width ?? 0);

    // 2. Calculate SMA of BB Widths
    let widthSum = 0;
    const latestIdx = candles.length - 1;

    // SMA(Width, 50) at the last index
    for (let i = 0; i < bbWidthSmaPeriod; i++) {
        widthSum += bbWidths[latestIdx - i];
    }
    const widthSMA = widthSum / bbWidthSmaPeriod;
    const currentWidth = bbWidths[latestIdx];

    // Check Condition 1: BB Width < SMA(Width, 50)
    const isSqueezing = currentWidth < widthSMA;
    if (!isSqueezing) return false;

    // 3. Calculate ATRs and check decay
    const atrs = calculateATR(candles, atrPeriod);

    // Check Condition 2: ATR decreasing for 'atrDecayCount' candles
    // Indices: [latestIdx - 9] to [latestIdx] must be strictly decreasing or non-increasing
    // We compare each with its predecessor.
    let isAtrDecaying = true;
    for (let i = 0; i < atrDecayCount; i++) {
        const currentAtr = atrs[latestIdx - i];
        const prevAtr = atrs[latestIdx - i - 1];

        if (currentAtr === null || prevAtr === null || currentAtr >= prevAtr) {
            isAtrDecaying = false;
            break;
        }
    }

    return isAtrDecaying;
}

/**
 * validateImpulse - Impulse Candle Validator (15m)
 * 
 * CONDITIONS FOR LONG:
 * 1. Close > Upper Bollinger Band(20, 2)
 * 2. BodySize >= 1.3 * ATR(14)
 * 3. Volume >= 1.5 * SMA(Volume, 20)
 * 
 * CONDITIONS FOR SHORT:
 * 1. Close < Lower Bollinger Band(20, 2)
 * 2. BodySize >= 1.3 * ATR(14)
 * 3. Volume >= 1.5 * SMA(Volume, 20)
 * 
 * LOOKAHEAD PROTECTION:
 * - Operates on the provided array of closed candles.
 * - Logic applies strictly to the LAST closed candle in the array.
 */
export function validateImpulse(candles: Candle[]): ImpulsePhase {
    const bbPeriod = 20;
    const atrPeriod = 14;
    const volSmaPeriod = 20;

    if (candles.length < Math.max(bbPeriod, atrPeriod, volSmaPeriod)) {
        return ImpulsePhase.NONE;
    }

    const lastIdx = candles.length - 1;
    const current = candles[lastIdx];

    // 1. Bollinger Bands
    const bbResults = calculateBB(candles, bbPeriod, 2);
    const bb = bbResults[lastIdx];
    if (!bb) return ImpulsePhase.NONE;

    // 2. ATR for Body Size comparison
    const atrs = calculateATR(candles, atrPeriod);
    const atr = atrs[lastIdx];
    if (!atr) return ImpulsePhase.NONE;

    // 3. Volume SMA
    const volSmas = calculateVolumeSMA(candles, volSmaPeriod);
    const volSma = volSmas[lastIdx];
    if (!volSma) return ImpulsePhase.NONE;

    const bodySize = Math.abs(current.close - current.open);
    const bodyRequirement = 1.3 * atr;
    const volumeRequirement = 1.5 * volSma;

    const isBodyBigEnough = bodySize >= bodyRequirement;
    const isVolumeSpiked = current.volume >= volumeRequirement;

    if (isBodyBigEnough && isVolumeSpiked) {
        if (current.close > bb.upper) {
            return ImpulsePhase.LONG;
        }
        if (current.close < bb.lower) {
            return ImpulsePhase.SHORT;
        }
    }

    return ImpulsePhase.NONE;
}

/**
 * calculatePullbackEntry - Entry logic after an impulse candle.
 * 
 * LOGIC:
 * 1. Calculate the body range of the impulse candle.
 * 2. Entry zone = 38%–50% retracement from the close towards the open.
 * 3. Return the nextCandle's open if it's within the zone, otherwise null.
 * 
 * @param impulseCandle The candle that triggered the impulse signal.
 * @param nextCandle The candle where the entry is attempted (usually currentCandle in executeMarketPulse).
 * @param side The direction of the trade.
 * @returns entryPrice (number) or null.
 */
export function calculatePullbackEntry(impulseCandle: Candle, nextCandle: Candle, side: 'LONG' | 'SHORT'): number | null {
    const bodySize = Math.abs(impulseCandle.close - impulseCandle.open);
    const nextOpen = nextCandle.open;

    if (side === 'LONG') {
        const zoneTop = impulseCandle.close - (0.38 * bodySize);
        const zoneBottom = impulseCandle.close - (0.50 * bodySize);
        if (nextOpen <= zoneTop && nextOpen >= zoneBottom) {
            return nextOpen;
        }
    } else {
        const zoneBottom = impulseCandle.close + (0.38 * bodySize);
        const zoneTop = impulseCandle.close + (0.50 * bodySize);
        if (nextOpen >= zoneBottom && nextOpen <= zoneTop) {
            return nextOpen;
        }
    }

    return null;
}

/**
 * calculateRiskLevels - Risk management logic for trade entries.
 * 
 * LOGIC:
 * 1. Stop Loss: Placed behind the high/low of the impulse candle ± 0.3 * ATR buffer.
 * 2. Take Profit: Fixed Risk:Reward ratio of 2.5.
 * 
 * @param entryPrice The price where the trade is opened.
 * @param side The direction of the trade ('LONG' | 'SHORT').
 * @param impulseCandle The candle that triggered the impulse.
 * @param atr The ATR value at the time of the impulse.
 * @returns Object with stopLoss, takeProfit, and rr.
 */
export function calculateRiskLevels(
    entryPrice: number,
    side: 'LONG' | 'SHORT',
    impulseCandle: Candle,
    atr: number,
    rr: number = 2.5
): { stopLoss: number, takeProfit: number, rr: number } {
    const atrBuffer = 0.3 * atr;
    let stopLoss: number;

    if (side === 'LONG') {
        stopLoss = impulseCandle.low - atrBuffer;
    } else {
        stopLoss = impulseCandle.high + atrBuffer;
    }

    const riskDistance = Math.abs(entryPrice - stopLoss);
    const rewardDistance = riskDistance * rr;

    const takeProfit = side === 'LONG'
        ? entryPrice + rewardDistance
        : entryPrice - rewardDistance;

    return { stopLoss, takeProfit, rr };
}
