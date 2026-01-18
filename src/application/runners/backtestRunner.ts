import * as path from 'path';
import * as fs from 'fs';
import { DataLoader } from '../services/DataLoader';
import { SqliteRepository } from '../../infrastructure/database/SqliteRepository';
import { BinanceService } from '../../infrastructure/exchange/BinanceService';
import { BacktestEngine } from '../services/backtest/BacktestEngine';
import { ReportGenerator } from '../services/backtest/ReportGenerator';
import { DEFAULT_CONFIG } from '../../domain/config';
import { Candle } from '../../domain/types';

/**
 * Main Backtest Runner
 * Coordinates data loading, engine execution, and reporting.
 */
async function main() {
    console.log('--- DONCHI-CHAN BACKTEST RUNNER ---');

    // 1. Initialize Infrastructure
    const dbPath = path.join(__dirname, '../../../data/backtest.db');
    const schemaPath = path.join(__dirname, '../../infrastructure/database/schema.sql');

    // Ensure data directory exists
    if (!fs.existsSync(path.dirname(dbPath))) {
        fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }

    const db = new SqliteRepository(dbPath, schemaPath);
    const exchange = new BinanceService();
    const loader = new DataLoader(db, exchange);
    const engine = new BacktestEngine(DEFAULT_CONFIG);
    const reporter = new ReportGenerator();

    // 2. Define Backtest Range (Last 30 days)
    const days = 30;
    const endTime = Date.now();
    const startTime = endTime - (days * 24 * 60 * 60 * 1000);
    const warmupCandles = 100; // Buffer for indicators

    console.log(`[Runner] Backtest Period: ${new Date(startTime).toISOString()} to ${new Date(endTime).toISOString()}`);

    // 3. Sync Data for all configured symbols
    const dataMap = new Map<string, Candle[]>();

    for (const symbol of DEFAULT_CONFIG.symbols) {
        process.stdout.write(`[Runner] Syncing ${symbol}... `);
        const candles = await loader.syncCandles(
            symbol,
            DEFAULT_CONFIG.timeframe,
            startTime,
            endTime,
            warmupCandles
        );
        dataMap.set(symbol, candles);
        process.stdout.write(`Done (${candles.length} candles)\n`);
    }

    // 4. Run Backtest
    console.log('[Runner] Starting Engine...');
    const report = await engine.run(dataMap);
    console.log('[Runner] Backtest Completed.');

    // 5. Generate and Save Report
    const markdown = reporter.generateMarkdown(report);
    const reportPath = path.join(__dirname, '../../../reports/last_backtest.md');

    if (!fs.existsSync(path.dirname(reportPath))) {
        fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    }

    fs.writeFileSync(reportPath, markdown);

    const wins = report.trades.filter(t => t.pnl > 0).length;
    const losses = report.trades.length - wins;

    console.log('\n--- SUMMARY ---');
    console.log(`Final Balance: ${report.finalBalance.toFixed(2)} USDT`);
    console.log(`Total Trades: ${report.trades.length} (Wins: ${wins} / Losses: ${losses})`);
    console.log(`Win Rate:      ${report.winRate.toFixed(2)}%`);
    console.log(`Total Fees:    ${report.totalFees.toFixed(2)} USDT`);
    console.log(`Sharpe Ratio:  ${report.sharpeRatio.toFixed(2)}`);
    console.log(`Max Drawdown:  ${report.maxDrawdown.toFixed(2)}%`);
    console.log(`Report saved to: ${reportPath}`);
}

main().catch(err => {
    console.error('Backtest Runner Failed:', err);
    process.exit(1);
});
