import * as path from 'path';
import * as fs from 'fs';
import { DataLoader } from '../application/services/DataLoader';
import { SqliteRepository } from '../infrastructure/database/SqliteRepository';
import { BinanceService } from '../infrastructure/exchange/BinanceService';
import { BacktestEngine } from '../application/services/backtest/BacktestEngine';
import { ReportGenerator } from '../application/services/backtest/ReportGenerator';
import { DEFAULT_CONFIG } from '../domain/config';
import { BacktestReport, Candle, TradeResult } from '../domain/types';

interface SymbolSummaryRow {
    group: string;
    pnl: number;
    trades: number;
    winRate: number;
}

interface MonthlySummaryRow {
    month: string;
    tradeCount: number;
    wins: number;
    losses: number;
    pnl: number;
}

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

    const runId = Date.now();
    const reportPath = path.join(reportsDir, `backtest_${runId}.md`);
    fs.writeFileSync(reportPath, markdown);
    let datasetPath: string | null = null;

    if (DEFAULT_CONFIG.backtest.exportSignalDataset) {
        datasetPath = path.join(reportsDir, `signal_dataset_${runId}.csv`);
        fs.writeFileSync(datasetPath, toCsv(report.signalDataset));
    }

    console.log(`\n${formatBacktestSummary(report, DEFAULT_CONFIG.risk.initialBalance)}`);
    console.log(`\n⏱️ EXECUTION\n   ├─ Runtime:           ${durationExecute.toFixed(2)}s`);
    console.log(`   ├─ Sharpe Ratio:      ${report.sharpeRatio.toFixed(2)}`);
    console.log(`   ├─ Total Fees:        ${report.totalFees.toFixed(2)} USDT`);
    if (datasetPath) {
        console.log(`   ├─ Signal Dataset:    ${datasetPath}`);
    }
    console.log(`   └─ Report:            ${reportPath}`);
}

run().catch(console.error);

function formatBacktestSummary(report: BacktestReport, initialBalance: number): string {
    const summary = buildSummary(report, initialBalance);
    const lines = [
        '╔════════════════════════════════════════════════════════════════╗',
        '║                    📊 BACKTEST SUMMARY                       ║',
        '╚════════════════════════════════════════════════════════════════╝',
        '',
        '📈 OVERALL PERFORMANCE',
        `   ├─ Initial Balance:   ${summary.initialBalance.toFixed(2)} USDT`,
        `   ├─ Final Balance:     ${summary.finalBalance.toFixed(2)} USDT`,
        `   ├─ Total Return:      ${formatSignedPct(summary.totalReturnPct)} ${summary.totalReturnPct >= 0 ? '📈' : '📉'}`,
        `   ├─ Max Drawdown:      -${summary.maxDrawdownPct.toFixed(2)}% 📉`,
        `   └─ Trade Count:       ${summary.tradeCount}`,
        '',
        '🎯 TRADING STATISTICS',
        `   ├─ Win Rate:          ${(summary.winRate * 100).toFixed(1)}% (${summary.wins}/${summary.tradeCount}) ${summary.winRate >= 0.45 && summary.winRate <= 0.55 ? '⚖️' : ''}`.trimEnd(),
        `   ├─ Avg Trade PnL:     ${formatSignedNumber(summary.avgTradePnl)} USDT`,
        `   ├─ Avg Trade Return:  ${formatSignedPct(summary.avgTradeReturnPct)}`,
        `   └─ Expectancy:        ${formatSignedNumber(summary.expectancyPnl)} USDT/trade`,
        '',
        '📊 PERFORMANCE BY SYMBOL'
    ];

    for (const [index, row] of summary.pnlBySymbol.entries()) {
        const branch = index === summary.pnlBySymbol.length - 1 ? '└─' : '├─';
        lines.push(
            `   ${branch} ${row.group.padEnd(10)} │ ${formatRateBar(row.winRate, 20)} ${(row.winRate * 100).toFixed(1).padStart(5)}% │ ${formatSignedNumber(row.pnl, 3).padStart(10)} USDT │ ${String(row.trades).padStart(2)} trades ${resultIcon(row.pnl)}`
        );
    }

    lines.push('');
    lines.push('🗓️ MONTHLY SUMMARY');
    lines.push('   Month        Trades   Wins   Losses        PnL');
    lines.push('   ──────────────────────────────────────────────');

    if (summary.monthlySummary.length > 0) {
        for (const row of summary.monthlySummary) {
            lines.push(
                `   ${row.month.padEnd(12)} ${String(row.tradeCount).padStart(6)} ${String(row.wins).padStart(6)} ${String(row.losses).padStart(8)} ${(formatSignedNumber(row.pnl, 3) + ' USDT').padStart(12)}`
            );
        }
    } else {
        lines.push('   -');
    }

    return lines.join('\n');
}

function buildSummary(report: BacktestReport, initialBalance: number) {
    const wins = report.trades.filter(trade => trade.pnl > 0);
    const losses = report.trades.filter(trade => trade.pnl <= 0);
    const tradeCount = report.trades.length;
    const totalReturnPct = initialBalance > 0 ? ((report.finalBalance - initialBalance) / initialBalance) * 100 : 0;
    const avgTradePnl = tradeCount > 0 ? report.totalPnl / tradeCount : 0;
    const avgTradeReturnPct = tradeCount > 0
        ? report.trades.reduce((sum, trade) => sum + trade.pnlPercentage, 0) / tradeCount
        : 0;
    const avgWin = wins.length > 0 ? wins.reduce((sum, trade) => sum + trade.pnl, 0) / wins.length : 0;
    const avgLoss = losses.length > 0 ? losses.reduce((sum, trade) => sum + trade.pnl, 0) / losses.length : 0;
    const winRate = tradeCount > 0 ? wins.length / tradeCount : 0;
    const expectancyPnl = tradeCount > 0 ? (winRate * avgWin) + ((1 - winRate) * avgLoss) : 0;

    return {
        initialBalance,
        finalBalance: report.finalBalance,
        totalReturnPct,
        maxDrawdownPct: report.maxDrawdown,
        tradeCount,
        winRate,
        wins: wins.length,
        avgTradePnl,
        avgTradeReturnPct,
        expectancyPnl,
        pnlBySymbol: buildSymbolSummary(report),
        monthlySummary: buildMonthlySummary(report.trades)
    };
}

function buildSymbolSummary(report: BacktestReport): SymbolSummaryRow[] {
    return Object.values(report.symbolStats)
        .map(row => ({
            group: row.symbol,
            pnl: row.netPnl,
            trades: row.trades,
            winRate: row.trades > 0 ? row.wins / row.trades : 0
        }))
        .sort((left, right) => right.pnl - left.pnl);
}

function buildMonthlySummary(trades: TradeResult[]): MonthlySummaryRow[] {
    const monthly = new Map<string, MonthlySummaryRow>();

    for (const trade of trades) {
        const month = new Date(trade.exitTime).toISOString().slice(0, 7);
        const current = monthly.get(month) || {
            month,
            tradeCount: 0,
            wins: 0,
            losses: 0,
            pnl: 0
        };

        current.tradeCount += 1;
        current.pnl += trade.pnl;
        if (trade.pnl > 0) current.wins += 1;
        else current.losses += 1;

        monthly.set(month, current);
    }

    return Array.from(monthly.values()).sort((left, right) => left.month.localeCompare(right.month));
}

function formatSignedPct(value: number): string {
    const sign = value >= 0 ? '+' : '';
    return `${sign}${value.toFixed(2)}%`;
}

function formatSignedNumber(value: number, digits: number = 2): string {
    const sign = value >= 0 ? '+' : '';
    return `${sign}${value.toFixed(digits)}`;
}

function formatRateBar(rate: number, width: number): string {
    const clamped = Math.max(0, Math.min(1, rate));
    const filled = Math.round(clamped * width);
    return `${'█'.repeat(filled)}${'░'.repeat(Math.max(0, width - filled))}`;
}

function resultIcon(pnl: number): string {
    if (pnl > 0) return '✅';
    if (pnl < 0) return '❌';
    return '➖';
}

function toCsv<T extends object>(rows: T[]): string {
    if (rows.length === 0) {
        return '';
    }

    const headers = Object.keys(rows[0]) as Array<keyof T>;
    const csvRows = [
        headers.map(header => String(header)).join(','),
        ...rows.map(row => headers.map(header => escapeCsvValue(row[header])).join(','))
    ];

    return `${csvRows.join('\n')}\n`;
}

function escapeCsvValue(value: unknown): string {
    if (value === null || value === undefined) return '';

    const text = String(value);
    if (!/[",\n]/.test(text)) return text;

    return `"${text.replace(/"/g, '""')}"`;
}
