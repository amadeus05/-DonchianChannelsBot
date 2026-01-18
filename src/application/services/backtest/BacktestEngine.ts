import { Candle, StrategyContext, Position, TradeResult, BacktestReport, SymbolStats, EquityPoint } from '../../../domain/types';
import { SRLevelIndicator } from '../../../domain/indicators/SRLevelIndicator';
import { HTFAggregator } from '../../../domain/indicators/HTFAggregator';
import { StrategyEngine, StrategyDecision } from '../strategy/StrategyEngine';
import { DonchianChannel, DonchianResult } from '../../../domain/indicators/DonchianChannel';
import { LWTIIndicator } from '../../../domain/indicators/LWTIIndicator';
import { HTFTrendFilter } from '../../../domain/indicators/HTFTrendFilter';
import { VolumeFilter } from '../../../domain/indicators/VolumeFilter';
import { PositionManager } from '../trading/PositionManager';
import { AppConfig } from '../../../domain/config';

/**
 * BacktestEngine - Optimized for Larry Williams Dynamic DC Strategy.
 */
const COLORS = {
    RESET: "\x1b[0m",
    GREEN: "\x1b[32m",
    RED: "\x1b[31m",
    CYAN: "\x1b[36m",
    YELLOW: "\x1b[33m",
    GRAY: "\x1b[90m"
};

export class BacktestEngine {
    private strategy = new StrategyEngine();
    private posManager = new PositionManager();
    private indicators: Map<string, {
        lwti: LWTIIndicator,
        htf: HTFTrendFilter,
        vol: VolumeFilter,
        sr: SRLevelIndicator,
        agg: HTFAggregator,
        lastDonchian: DonchianResult | null
    }> = new Map();

    private pendingActions: Map<string, StrategyDecision | null> = new Map();

    private balance: number;
    private trades: TradeResult[] = [];
    private equityCurve: EquityPoint[] = [];

    constructor(private config: AppConfig) {
        this.balance = config.risk.initialBalance;
        this.equityCurve.push({ timestamp: 0, balance: config.risk.initialBalance });
    }

    async run(dataMap: Map<string, Candle[]>, tradingStartTimestamp: number): Promise<BacktestReport> {
        for (const symbol of this.config.symbols) {
            const srCfg = this.config.indicators.supportResistance;
            this.indicators.set(symbol, {
                lwti: new LWTIIndicator(this.config.indicators.lwti.period, this.config.indicators.lwti.smoothing),
                htf: new HTFTrendFilter(this.config.indicators.htfTrend.timeframeMs, this.config.indicators.htfTrend.maPeriod),
                vol: new VolumeFilter(this.config.indicators.volume.period),
                sr: new SRLevelIndicator(srCfg.lookbackCandles, srCfg.pivotLeftBars, srCfg.pivotRightBars, srCfg.zoneMergeThreshold),
                agg: new HTFAggregator(3600000), // 1h
                lastDonchian: null
            });
            this.pendingActions.set(symbol, null);
        }

        const timebuckets = new Map<number, { symbol: string, candle: Candle }[]>();
        for (const [symbol, candles] of dataMap) {
            for (const candle of candles) {
                const list = timebuckets.get(candle.timestamp) || [];
                list.push({ symbol, candle });
                timebuckets.set(candle.timestamp, list);
            }
        }

        const sortedTimestamps = Array.from(timebuckets.keys()).sort((a, b) => a - b);
        const currentIndices: Map<string, number> = new Map();
        for (const symbol of this.config.symbols) {
            currentIndices.set(symbol, 0);
        }

        for (const ts of sortedTimestamps) {
            const entries = timebuckets.get(ts)!;
            const isWarmup = ts < tradingStartTimestamp;

            // PHASE 1: EXECUTION
            if (!isWarmup) {
                for (const entry of entries) {
                    this.executeMarketPulse(entry.symbol, entry.candle);
                }
            }

            // PHASE 2: INDICATOR UPDATE
            for (const entry of entries) {
                const { symbol, candle } = entry;
                const state = this.indicators.get(symbol)!;
                state.lwti.update(candle);
                state.htf.update(candle);
                state.vol.update(candle);

                // S/R Integration: Aggregate 1H and update SR indicator on close
                const closed1h = state.agg.update(candle);
                if (closed1h) {
                    state.sr.update(closed1h);
                }
            }

            // PHASE 3: STRATEGY EVALUATION
            const pulseBalance = this.balance;

            for (const entry of entries) {
                const { symbol, candle } = entry;
                const state = this.indicators.get(symbol)!;
                const history = dataMap.get(symbol)!;
                const currentIdx = currentIndices.get(symbol)!;

                const lwtiVal = state.lwti.last();
                const htfRes = state.htf.last();

                const lookback = this.config.indicators.donchianPeriod + 2;
                const donchianRes = DonchianChannel.last(
                    history.slice(Math.max(0, currentIdx - lookback), currentIdx + 1),
                    this.config.indicators.donchianPeriod
                );
                state.lastDonchian = donchianRes;

                // Update Stop Loss for active position (Ratchet Trailing Logic)
                const pos = this.posManager.getPosition(symbol);
                if (pos && donchianRes) {
                    if (pos.side === 'LONG') {
                        // Для лонга подтягиваем стоп только вверх
                        if (donchianRes.middle > pos.stopLoss) {
                            pos.stopLoss = donchianRes.middle;
                        }
                    } else {
                        // Для шорта подтягиваем стоп только вниз
                        if (donchianRes.middle < pos.stopLoss) {
                            pos.stopLoss = donchianRes.middle;
                        }
                    }
                }

                if (isWarmup) {
                    currentIndices.set(symbol, currentIdx + 1);
                    continue;
                }

                if (!donchianRes || lwtiVal === null) {
                    currentIndices.set(symbol, currentIdx + 1);
                    continue;
                }

                const context: StrategyContext = {
                    symbol,
                    timeframe: this.config.timeframe,
                    currentCandle: candle,
                    history: history.slice(Math.max(0, currentIdx - 50), currentIdx + 1),
                    indicators: {
                        donchian: donchianRes,
                        lwti: lwtiVal,
                        htfTrend: htfRes,
                        volume: {
                            isSpiked: state.vol.isHighVolume(),
                            ratio: state.vol.getRatio(candle) || 0
                        },
                        nearestLevels: state.sr.getNearestLevels(candle.close)
                    },
                    position: pos,
                    accountBalance: pulseBalance
                };

                const decision = this.strategy.evaluate(context);
                if (decision.action !== 'HOLD') {
                    this.pendingActions.set(symbol, decision);
                }
                currentIndices.set(symbol, currentIdx + 1);
            }

            this.equityCurve.push({ timestamp: ts, balance: this.balance });
        }

        return this.generateReport();
    }

    private executeMarketPulse(symbol: string, candle: Candle) {
        // 1. Check Intraday SL/TP
        const pos = this.posManager.getPosition(symbol);
        if (pos) {
            if (pos.side === 'LONG') {
                if (candle.low <= pos.stopLoss) {
                    this.closePosition(symbol, candle, pos.stopLoss, '❌ STOP_LOSS');
                } else if (candle.high >= pos.takeProfit) {
                    this.closePosition(symbol, candle, pos.takeProfit, '✅ TAKE_PROFIT');
                }
            } else {
                if (candle.high >= pos.stopLoss) {
                    this.closePosition(symbol, candle, pos.stopLoss, '❌ STOP_LOSS');
                } else if (candle.low <= pos.takeProfit) {
                    this.closePosition(symbol, candle, pos.takeProfit, '✅ TAKE_PROFIT');
                }
            }
        }

        // 2. Process Pending Strategy Actions (Market Entry/Flip)
        const pending = this.pendingActions.get(symbol);
        if (!pending) return;

        const currentPrice = candle.open;
        const slippage = currentPrice * this.config.execution.slippage;

        if (pending.action === 'OPEN_LONG' || pending.action === 'FLIP_TO_LONG') {
            this.closePosition(symbol, candle, currentPrice - slippage, 'FLIP');
            this.openPosition(symbol, 'LONG', candle, currentPrice + slippage, pending);
        } else if (pending.action === 'OPEN_SHORT' || pending.action === 'FLIP_TO_SHORT') {
            this.closePosition(symbol, candle, currentPrice + slippage, 'FLIP');
            this.openPosition(symbol, 'SHORT', candle, currentPrice - slippage, pending);
        } else if (pending.action === 'CLOSE') {
            const exitPrice = (this.posManager.getPosition(symbol)?.side === 'LONG')
                ? currentPrice - slippage
                : currentPrice + slippage;
            this.closePosition(symbol, candle, exitPrice, 'STRATEGY');
        }

        this.pendingActions.set(symbol, null);
    }

    private openPosition(symbol: string, side: 'LONG' | 'SHORT', candle: Candle, entryPrice: number, decision: StrategyDecision) {
        const stopLoss = decision.stopLossPrice || 0;
        const takeProfit = decision.takeProfitPrice || 0;

        // Risk-based sizing
        const riskPerTrade = this.balance * (this.config.risk.riskPerTradePercent / 100);
        const stopDistance = Math.abs(entryPrice - stopLoss);

        if (stopDistance <= 0) return;

        // Position Size = Risk / Distance
        const quantity = (riskPerTrade / stopDistance) * this.config.risk.defaultLeverage;

        const commission = (entryPrice * quantity) * this.config.execution.commission;
        this.balance -= commission;

        this.posManager.open(symbol, side, entryPrice, quantity, this.config.risk.defaultLeverage, candle.timestamp, stopLoss, takeProfit);

        // Smart Log OPEN
        const timeStr = new Date(candle.timestamp).toISOString().replace('T', ' ').substring(0, 16);
        const color = side === 'LONG' ? COLORS.GREEN : COLORS.RED;
        const ind = decision.indicators;
        const indStr = ind ? `(${ind.isBullish ? 'Bullish' : 'Bearish'}), LWTI=${ind.lwti?.toFixed(1)} (${(ind.lwti || 0) > 50 ? 'Green' : 'Red'}), Vol=${ind.volStatus}` : 'N/A';

        console.log(`${COLORS.GRAY}[⭐️ TRADE OPEN]${COLORS.RESET} ${color}${symbol} ${side}${COLORS.RESET} @ ${entryPrice.toFixed(2)}`);
        console.log(`   Reason: ${decision.reason} | Time: ${timeStr}`);
        console.log(`   Indicators: ${indStr}`);
        console.log(`   Setup: SL=${stopLoss.toFixed(2)} (MidLine), TP=${takeProfit.toFixed(2)} (2R)`);
    }

    private formatDuration(ms: number): string {
        const totalMinutes = Math.floor(ms / 60000);
        const hours = Math.floor(totalMinutes / 60);
        const minutes = totalMinutes % 60;
        return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
    }

    private closePosition(symbol: string, candle: Candle, price: number, reason: string) {
        const result = this.posManager.close(symbol, 999999);
        if (!result) return;

        const { position: pos, closedQuantity: quantity } = result;
        const exitFee = (price * quantity) * this.config.execution.commission;

        const grossPnl = pos.side === 'LONG'
            ? (price - pos.entryPrice) * quantity
            : (pos.entryPrice - price) * quantity;

        const netPnl = grossPnl - exitFee;
        const pnlPct = (netPnl / (pos.entryPrice * pos.quantity / pos.leverage)) * 100; // Adjusted for leverage-based margin if needed, but here simple pct
        const pnlPctSimple = (netPnl / (pos.entryPrice * pos.quantity)) * 100;

        this.balance += grossPnl - exitFee;

        // Smart Log CLOSE
        const duration = this.formatDuration(candle.timestamp - pos.entryTime);
        const pnlColor = netPnl >= 0 ? COLORS.GREEN : COLORS.RED;
        const sideColor = pos.side === 'LONG' ? COLORS.GREEN : COLORS.RED;

        console.log(`${COLORS.GRAY}[🏁 TRADE CLOSE]${COLORS.RESET} ${sideColor}${symbol} ${pos.side}${COLORS.RESET} @ ${price.toFixed(2)}`);
        console.log(`   Reason: ${reason}`);
        console.log(`   Result: ${pnlColor}${netPnl >= 0 ? '+' : ''}${netPnl.toFixed(2)} USDT (${pnlPctSimple.toFixed(2)}%)${COLORS.RESET} | Duration: ${duration}\n`);

        this.trades.push({
            id: pos.id,
            symbol: pos.symbol,
            side: pos.side,
            entryPrice: pos.entryPrice,
            exitPrice: price,
            quantity: pos.quantity,
            pnl: netPnl,
            pnlPercentage: pnlPctSimple,
            leverage: pos.leverage,
            fees: (pos.entryPrice * quantity * this.config.execution.commission) + exitFee,
            entryTime: pos.entryTime,
            exitTime: candle.timestamp,
            exitReason: reason as any
        });
    }

    private generateReport(): BacktestReport {
        const winRate = this.trades.length > 0
            ? (this.trades.filter(t => t.pnl > 0).length / this.trades.length) * 100
            : 0;

        const totalFees = this.trades.reduce((sum, t) => sum + t.fees, 0);
        const maxDrawdown = this.calculateMaxDrawdown();
        const sharpeRatio = this.calculateSharpeRatio();

        const symbolStats: Record<string, SymbolStats> = {};
        for (const symbol of this.config.symbols) {
            const symTrades = this.trades.filter(t => t.symbol === symbol);
            const wins = symTrades.filter(t => t.pnl > 0).length;
            const netPnl = symTrades.reduce((sum, t) => sum + t.pnl, 0);

            symbolStats[symbol] = {
                symbol,
                trades: symTrades.length,
                wins,
                losses: symTrades.length - wins,
                netPnl,
                avgTrade: symTrades.length > 0 ? netPnl / symTrades.length : 0
            };
        }

        return {
            trades: this.trades,
            finalBalance: this.balance,
            totalPnl: this.balance - this.config.risk.initialBalance,
            totalFees,
            winRate,
            maxDrawdown,
            sharpeRatio,
            symbolStats,
            equityCurve: this.equityCurve
        };
    }

    private calculateMaxDrawdown(): number {
        let maxEquity = -Infinity;
        let maxDD = 0;

        for (const point of this.equityCurve) {
            if (point.balance > maxEquity) {
                maxEquity = point.balance;
            }
            const drawdown = (maxEquity - point.balance) / maxEquity * 100;
            if (drawdown > maxDD) {
                maxDD = drawdown;
            }
        }
        return maxDD;
    }

    private calculateSharpeRatio(): number {
        if (this.trades.length < 2) return 0;
        const returns = this.trades.map(t => t.pnlPercentage / 100);
        const avgReturn = returns.reduce((a, b) => a + b, 0) / returns.length;
        const variance = returns.reduce((a, b) => a + Math.pow(b - avgReturn, 2), 0) / returns.length;
        const stdDev = Math.sqrt(variance);
        return stdDev === 0 ? 0 : (avgReturn / stdDev) * Math.sqrt(this.trades.length);
    }
}
