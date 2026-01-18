import axios from 'axios';
import { IExchangeService } from '../../domain/interfaces';
import { Candle } from '../../domain/types';

export class BinanceService implements IExchangeService {
    private readonly baseUrl = 'https://fapi.binance.com';

    async fetchCandles(symbol: string, timeframe: string, startTime: number, limit = 1000): Promise<Candle[]> {
        try {
            const response = await axios.get(`${this.baseUrl}/fapi/v1/klines`, {
                params: {
                    symbol: symbol.toUpperCase(),
                    interval: timeframe,
                    startTime,
                    limit
                }
            });

            return response.data.map((k: any[]) => ({
                timestamp: k[0],
                open: parseFloat(k[1]),
                high: parseFloat(k[2]),
                low: parseFloat(k[3]),
                close: parseFloat(k[4]),
                volume: parseFloat(k[5]),
                isClosed: true // REST klines are historical/closed
            }));
        } catch (error: any) {
            console.error(`Failed to fetch candles from Binance: ${error.message}`);
            return [];
        }
    }
}
