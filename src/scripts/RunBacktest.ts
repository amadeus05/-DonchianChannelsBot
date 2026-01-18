import * as path from 'path';
import * as fs from 'fs';
import { DataLoader } from '../application/services/DataLoader';
import { SqliteRepository } from '../infrastructure/database/SqliteRepository';
import { BinanceService } from '../infrastructure/exchange/BinanceService';
import { BacktestEngine } from '../application/services/backtest/BacktestEngine';
import { ReportGenerator } from '../application/services/backtest/ReportGenerator';
import { DEFAULT_CONFIG } from '../domain/config';
import { Candle } from '../domain/types';

/**
 * Advanced Backtest Runner
 * Supports Date Ranges, Indicator Warmup, and Parallel Loading.
 */
async function run() {
    console.log('--- ADVANCED BACKTEST RUNNER ---');

    // 1. Parse Config
    const startTs = new Date(DEFAULT_CONFIG.backtest.startDate).getTime();
    const endTs = new Date(DEFAULT_CONFIG.backtest.endDate).getTime();
    const warmupCount = DEFAULT_CONFIG.backtest.warmupCandles;

    if (isNaN(startTs) || isNaN(endTs)) {
        throw new Error('Invalid date format in config. Use YYYY-MM-DD HH:mm:ss');
    }

    console.log(`[Config] Trading Start: ${DEFAULT_CONFIG.backtest.startDate}`);
    console.log(`[Config] Trading End:   ${DEFAULT_CONFIG.backtest.endDate}`);
    console.log(`[Config] Warmup Bars:  ${warmupCount}`);

    // 2. Initialize Infrastructure
    const dataDir = path.join(__dirname, '../../data');
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

    const dbPath = path.join(dataDir, 'backtest.db');
    const schemaPath = path.join(__dirname, '../infrastructure/database/schema.sql');

    const db = new SqliteRepository(dbPath, schemaPath);
    const exchange = new BinanceService();
    const loader = new DataLoader(db, exchange);
    const engine = new BacktestEngine(DEFAULT_CONFIG);
    const reporter = new ReportGenerator();

    // 3. Parallel Data Synchronization
    console.log(`[Runner] Syncing data for ${DEFAULT_CONFIG.symbols.length} symbols...`);
    const dataMap = new Map<string, Candle[]>();

    try {
        await Promise.all(DEFAULT_CONFIG.symbols.map(async (symbol) => {
            const candles = await loader.syncCandles(
                symbol,
                DEFAULT_CONFIG.timeframe,
                startTs,
                endTs,
                warmupCount
            );
            dataMap.set(symbol, candles);
            console.log(`[Runner] ${symbol}: Loaded ${candles.length} candles.`);
        }));
    } catch (error) {
        console.error('[Runner] Data Sync Failed:', error);
        return;
    }

    // 4. Execute Backtest
    console.log('[Runner] Starting Engine (with warmup)...');
    const startTimeExecute = Date.now();
    const report = await engine.run(dataMap, startTs);
    const durationExecute = (Date.now() - startTimeExecute) / 1000;
    console.log(`[Runner] Completed in ${durationExecute.toFixed(2)}s.`);

    // 5. Generate and Save Report
    const markdown = reporter.generateMarkdown(report);
    const reportsDir = path.join(__dirname, '../../reports');
    if (!fs.existsSync(reportsDir)) fs.mkdirSync(reportsDir, { recursive: true });

    const reportPath = path.join(reportsDir, `backtest_${Date.now()}.md`);
    fs.writeFileSync(reportPath, markdown);

    const wins = report.trades.filter(t => t.pnl > 0).length;
    const losses = report.trades.length - wins;

    console.log('\n--- PERFORMANCE SUMMARY ---');
    console.log(`Execution Time: ${durationExecute.toFixed(2)}s`);
    console.log(`Final Balance:  ${report.finalBalance.toFixed(2)} USDT`);
    console.log(`Total Trades:  ${report.trades.length} (W: ${wins} / L: ${losses})`);
    console.log(`Win Rate:      ${report.winRate.toFixed(2)}%`);
    console.log(`Total Fees:    ${report.totalFees.toFixed(2)} USDT`);
    console.log(`Sharpe Ratio:  ${report.sharpeRatio.toFixed(2)}`);
    console.log(`Max Drawdown:  ${report.maxDrawdown.toFixed(2)}%`);
    console.log(`Report:        ${reportPath}`);
}

run().catch(console.error);
