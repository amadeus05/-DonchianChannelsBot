import { Candle } from './types';

export interface IDatabaseService {
    getCandles(symbol: string, timeframe: string, startTime: number, endTime: number, tableName?: string): Candle[];
    saveCandles(symbol: string, timeframe: string, candles: Candle[], tableName?: string): void;
    getLastCandleTimestamp(symbol: string, timeframe: string, tableName?: string): number | null;
}

export interface IExchangeService {
    fetchCandles(symbol: string, timeframe: string, startTime: number, limit?: number): Promise<Candle[]>;
}
