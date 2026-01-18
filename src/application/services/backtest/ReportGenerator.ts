import { BacktestReport, SymbolStats, EquityPoint } from '../../../domain/types';

/**
 * ReportGenerator - Formats Backtest results into human-readable Markdown.
 */
export class ReportGenerator {
    /**
     * Generates a complete Markdown report.
     */
    generateMarkdown(report: BacktestReport): string {
        return `
# Backtest Results Report
Generated on: ${new Date().toISOString()}

## 1. General Summary
| Metric | Value |
| :--- | :--- |
| **Final Balance** | ${report.finalBalance.toFixed(2)} USDT |
| **Total Net PnL** | ${report.totalPnl.toFixed(2)} USDT |
| **Total Fees Paid** | ${report.totalFees.toFixed(2)} USDT |
| **Win Rate** | ${report.winRate.toFixed(2)}% |
| **Max Drawdown** | ${report.maxDrawdown.toFixed(2)}% |
| **Sharpe Ratio** | ${report.sharpeRatio.toFixed(2)} |
| **Total Trades** | ${report.trades.length} |

## 2. Per-Symbol Statistics
| Symbol | Trades | Wins / Losses | Net PnL | Avg Trade |
| :--- | :---: | :---: | :---: | :---: |
${Object.values(report.symbolStats).map(s => this.formatSymbolRow(s)).join('\n')}

## 3. Equity Curve Data
> [!NOTE]
> This table shows a sampling of the account equity over time.

| Timestamp | Date | Balance (USDT) |
| :--- | :--- | :--- |
${this.formatEquityCurve(report.equityCurve)}

---
*End of Report*
`;
    }

    private formatSymbolRow(s: SymbolStats): string {
        return `| **${s.symbol}** | ${s.trades} | ${s.wins} / ${s.losses} | ${s.netPnl.toFixed(2)} | ${s.avgTrade.toFixed(2)} |`;
    }

    private formatEquityCurve(curve: EquityPoint[]): string {
        // Sample down if curve is too large (max 50 points for the report table)
        const sampleSize = 50;
        let sampled = curve;
        if (curve.length > sampleSize) {
            const step = Math.floor(curve.length / sampleSize);
            sampled = curve.filter((_, idx) => idx % step === 0);
        }

        return sampled.map(p => {
            const dateStr = new Date(p.timestamp).toISOString().replace('T', ' ').split('.')[0];
            return `| ${p.timestamp} | ${dateStr} | ${p.balance.toFixed(2)} |`;
        }).join('\n');
    }
}
