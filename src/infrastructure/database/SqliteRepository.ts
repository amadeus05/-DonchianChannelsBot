import Database from 'better-sqlite3';
import { IDatabaseService } from '../../domain/interfaces';
import { Candle } from '../../domain/types';
import * as fs from 'fs';

export class SqliteRepository implements IDatabaseService {
    private db: Database.Database;

    constructor(dbPath: string, schemaPath: string) {
        this.db = new Database(dbPath);
        const schema = fs.readFileSync(schemaPath, 'utf8');
        this.db.exec(schema);
    }

    getCandles(symbol: string, timeframe: string, startTime: number, endTime: number, tableName: string = 'candles'): Candle[] {
        const stmt = this.db.prepare(`
      SELECT open_time as timestamp, open, high, low, close, volume, 1 as isClosed
      FROM ${tableName}
      WHERE symbol = ? AND timeframe = ? AND open_time >= ? AND open_time <= ?
      ORDER BY open_time ASC
    `);

        return stmt.all(symbol, timeframe, startTime, endTime) as Candle[];
    }

    saveCandles(symbol: string, timeframe: string, candles: Candle[], tableName: string = 'candles'): void {
        const insert = this.db.prepare(`
      INSERT OR IGNORE INTO ${tableName} (symbol, timeframe, open_time, open, high, low, close, volume)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

        const insertMany = this.db.transaction((symbol: string, timeframe: string, candles: Candle[]) => {
            for (const candle of candles) {
                insert.run(symbol, timeframe, candle.timestamp, candle.open, candle.high, candle.low, candle.close, candle.volume);
            }
        });

        insertMany(symbol, timeframe, candles);
    }

    getLastCandleTimestamp(symbol: string, timeframe: string, tableName: string = 'candles'): number | null {
        const stmt = this.db.prepare(`
      SELECT MAX(open_time) as max_time
      FROM ${tableName}
      WHERE symbol = ? AND timeframe = ?
    `);
        const row = stmt.get(symbol, timeframe) as { max_time: number | null };
        return row?.max_time || null;
    }
}
