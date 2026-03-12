import { Candle, StrategyContext, TradeResult, BacktestReport, SymbolStats, EquityPoint, ImpulsePhase, SignalDatasetRow } from '../../../domain/types';
import { SRLevelIndicator } from '../../../domain/indicators/SRLevelIndicator';
import { HTFAggregator } from '../../../domain/indicators/HTFAggregator';
import { StrategyEngine, StrategyDecision } from '../strategy/StrategyEngine';
import { HTFTrendFilter } from '../../../domain/indicators/HTFTrendFilter';
import { PositionManager } from '../trading/PositionManager';
import { AppConfig } from '../../../domain/config';
import { calculateATR, calculateBB, calculateADX, calculateVolumeSMA, BollingerBands, isMarketTradable, detectCompression, validateImpulse, calculatePullbackEntry, calculateRiskLevels } from '../../../domain/indicators/QuantIndicators';

/**
 * BacktestEngine - Optimized for Quantitative Trading.
 */
const COLORS = {
    RESET: "\x1b[0m",
    GREEN: "\x1b[32m",
    RED: "\x1b[31m",
    CYAN: "\x1b[36m",
    YELLOW: "\x1b[33m",
    GRAY: "\x1b[90m"
};

const HTF_REGIME_WINDOW = 60;
const HTF_15M_WINDOW = 80;

interface TradeLogContext {
    direction: 'LONG' | 'SHORT';
    symbol: string;
    setupType: string;
    sideDecision: string;
    balanceBefore: number;
    entryTimestamp: number;
    entryPrice: number;
    quantity: number;
    stopPrice: number;
    takeProfitPrice: number;
}

interface ActiveSignalTradeContext {
    signalId: string;
    entryTimestamp: number;
    entryPrice: number;
    stopPrice: number;
    quantity: number;
}

export class BacktestEngine {
    private strategy: StrategyEngine;
    private posManager = new PositionManager();
    private indicators: Map<string, {
        htf: HTFTrendFilter,
        sr: SRLevelIndicator,
        agg1h: HTFAggregator,
        agg15m: HTFAggregator
    }> = new Map();

    private indicatorArrays: Map<string, {
        atr: (number | null)[],
        bb: (BollingerBands | null)[],
        adx: (number | null)[],
        volSMA: (number | null)[]
    }> = new Map();

    private htfHistory: Map<string, Candle[]> = new Map();
    private htf15mHistory: Map<string, Candle[]> = new Map();
    private htfTradableState: Map<string, boolean> = new Map();
    private compressionState: Map<string, boolean> = new Map();
    private impulseState: Map<string, ImpulsePhase> = new Map();
    private candleIndices: Map<string, number> = new Map();

    private pendingActions: Map<string, StrategyDecision | null> = new Map();
    private pendingSignalIds: Map<string, string | null> = new Map();
    private activeSignalContexts: Map<string, ActiveSignalTradeContext> = new Map();
    private tradeLogContexts: Map<string, TradeLogContext> = new Map();

    private balance: number;
    private trades: TradeResult[] = [];
    private signalDataset: SignalDatasetRow[] = [];
    private signalDatasetIndex: Map<string, number> = new Map();
    private signalSequence = 0;
    private equityCurve: EquityPoint[] = [];

    constructor(private config: AppConfig) {
        this.strategy = new StrategyEngine(config.risk.rewardToRiskRatio);
        this.balance = config.risk.initialBalance;
        this.equityCurve.push({ timestamp: 0, balance: config.risk.initialBalance });
    }

    async run(dataMap: Map<string, Candle[]>, tradingStartTimestamp: number): Promise<BacktestReport> {
        for (const symbol of this.config.symbols) {
            const srCfg = this.config.indicators.supportResistance;
            this.indicators.set(symbol, {
                htf: new HTFTrendFilter(this.config.indicators.htfTrend.timeframeMs, this.config.indicators.htfTrend.maPeriod),
                sr: new SRLevelIndicator(srCfg.lookbackCandles, srCfg.pivotLeftBars, srCfg.pivotRightBars, srCfg.zoneMergeThreshold),
                agg1h: new HTFAggregator(3600000), // 1h
                agg15m: new HTFAggregator(900000)  // 15m
            });

            // Pre-calculate functional indicators
            const candles = dataMap.get(symbol)!;
            this.indicatorArrays.set(symbol, {
                atr: calculateATR(candles, 14),
                bb: calculateBB(candles, 20, 2),
                adx: calculateADX(candles, 14),
                volSMA: calculateVolumeSMA(candles, 20)
            });

            this.htfHistory.set(symbol, []);
            this.htf15mHistory.set(symbol, []);
            this.htfTradableState.set(symbol, false);
            this.compressionState.set(symbol, false);
            this.impulseState.set(symbol, ImpulsePhase.NONE);
            this.candleIndices.set(symbol, 0);

            this.pendingActions.set(symbol, null);
            this.pendingSignalIds.set(symbol, null);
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

            // PHASE 1: EXECUTION (On Next Open)
            if (!isWarmup) {
                for (const entry of entries) {
                    this.executeMarketPulse(entry.symbol, entry.candle);
                }
            }

            // PHASE 2: INDICATOR UPDATE (On Current Close)
            for (const entry of entries) {
                const { symbol, candle } = entry;
                const state = this.indicators.get(symbol)!;
                state.htf.update(candle);

                // HTF Integrations
                const closed1h = state.agg1h.update(candle);
                if (closed1h) {
                    state.sr.update(closed1h);
                    const htfHist = this.htfHistory.get(symbol)!;
                    htfHist.push(closed1h);
                    this.trimWindow(htfHist, HTF_REGIME_WINDOW);
                    this.htfTradableState.set(symbol, isMarketTradable(htfHist));
                }

                const closed15m = state.agg15m.update(candle);
                if (closed15m) {
                    const htf15mHist = this.htf15mHistory.get(symbol)!;
                    htf15mHist.push(closed15m);
                    this.trimWindow(htf15mHist, HTF_15M_WINDOW);
                    this.compressionState.set(symbol, detectCompression(htf15mHist));
                    this.impulseState.set(symbol, validateImpulse(htf15mHist));
                }

                // Increment LTF index after processing all indicator/state updates for this candle
                this.candleIndices.set(symbol, this.candleIndices.get(symbol)! + 1);
            }

            // PHASE 3: STRATEGY EVALUATION (On Current Close)
            const pulseBalance = this.balance;

            for (const entry of entries) {
                const { symbol, candle } = entry;
                const state = this.indicators.get(symbol)!;
                const history = dataMap.get(symbol)!;
                const currentIdx = currentIndices.get(symbol)!;

                const htfRes = state.htf.last();
                const pos = this.posManager.getPosition(symbol);

                if (isWarmup) {
                    currentIndices.set(symbol, currentIdx + 1);
                    continue;
                }

                const arrays = this.indicatorArrays.get(symbol)!;

                const context: StrategyContext = {
                    symbol,
                    timeframe: this.config.timeframe,
                    currentCandle: candle,
                    history,
                    historyEndIndex: currentIdx,
                    hasTradedToday: false,
                    position: pos,
                    accountBalance: pulseBalance,
                    indicators: {
                        atr: arrays.atr[currentIdx],
                        bb: arrays.bb[currentIdx],
                        adx: arrays.adx[currentIdx],
                        volSMA: arrays.volSMA[currentIdx],
                        htfTradable: this.htfTradableState.get(symbol) || false,
                        isCompression: this.compressionState.get(symbol) || false,
                        impulse: this.impulseState.get(symbol) || ImpulsePhase.NONE,
                        lwti: null,
                        htfTrend: htfRes,
                        volume: {
                            isSpiked: candle.volume > (arrays.volSMA[currentIdx] || 0) * 1.5,
                            ratio: arrays.volSMA[currentIdx] ? candle.volume / arrays.volSMA[currentIdx]! : 1
                        },
                        nearestLevels: state.sr.getNearestLevels(candle.close)
                    }
                };

                const decision = this.strategy.evaluate(context);
                if (decision.action !== 'HOLD') {
                    this.pendingActions.set(symbol, decision);
                    if (this.isEntryDecision(decision)) {
                        const signalId = this.recordSignalCandidate(context, decision);
                        this.pendingSignalIds.set(symbol, signalId);
                    } else {
                        this.pendingSignalIds.set(symbol, null);
                    }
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

        // 2. Process Pending Strategy Actions (At Next Open)
        const pending = this.pendingActions.get(symbol);
        const pendingSignalId = this.pendingSignalIds.get(symbol) ?? null;
        if (!pending) return;

        if (this.config.backtest.requirePullbackEntry && pending.impulseCandle) {
            const side = pending.action.includes('LONG') ? 'LONG' : 'SHORT';
            const validatedPrice = calculatePullbackEntry(pending.impulseCandle, candle, side);

            if (validatedPrice === null) {
                if (this.config.backtest.verboseTrades) {
                    const timeStr = new Date(candle.timestamp).toISOString().replace('T', ' ').substring(0, 16);
                    console.log(`${COLORS.YELLOW}[ENTRY_CANCELLED]${COLORS.RESET} ${symbol}: Price ${candle.open.toFixed(2)} outside pullback zone | Time: ${timeStr}`);
                }
                if (pendingSignalId) {
                    this.finalizeSignalWithoutEntry(pendingSignalId, 'CANCELLED', 'ENTRY_VALIDATION_FAILED');
                }
                this.pendingActions.set(symbol, null);
                this.pendingSignalIds.set(symbol, null);
                return;
            }
        }

        const currentPrice = candle.open;
        const slippage = currentPrice * this.config.execution.slippage;

        if (pending.action === 'OPEN_LONG' || pending.action === 'FLIP_TO_LONG') {
            this.closePosition(symbol, candle, currentPrice - slippage, 'FLIP');
            this.openPosition(symbol, 'LONG', candle, currentPrice + slippage, pending, pendingSignalId);
        } else if (pending.action === 'OPEN_SHORT' || pending.action === 'FLIP_TO_SHORT') {
            this.closePosition(symbol, candle, currentPrice + slippage, 'FLIP');
            this.openPosition(symbol, 'SHORT', candle, currentPrice - slippage, pending, pendingSignalId);
        } else if (pending.action === 'CLOSE') {
            const exitPrice = (this.posManager.getPosition(symbol)?.side === 'LONG')
                ? currentPrice - slippage
                : currentPrice + slippage;
            this.closePosition(symbol, candle, exitPrice, 'STRATEGY');
        }

        this.pendingActions.set(symbol, null);
        this.pendingSignalIds.set(symbol, null);
    }

    private openPosition(symbol: string, side: 'LONG' | 'SHORT', candle: Candle, entryPrice: number, decision: StrategyDecision, signalId: string | null) {
        // Recalculate SL/TP based on new impulse-relative logic if applicable
        let stopLoss = decision.stopLossPrice || 0;
        let takeProfit = decision.takeProfitPrice || 0;
        const balanceBefore = this.balance;

        if (decision.impulseCandle) {
            const arrays = this.indicatorArrays.get(symbol);
            const ltfIdx = Math.max(0, (this.candleIndices.get(symbol) || 1) - 1);
            const atr = arrays?.atr[ltfIdx] || 0;

            if (atr > 0) {
                const risk = calculateRiskLevels(entryPrice, side, decision.impulseCandle, atr, this.config.risk.rewardToRiskRatio);
                stopLoss = risk.stopLoss;
                takeProfit = risk.takeProfit;
            }
        }

        const riskPerTrade = this.balance * (this.config.risk.riskPerTradePercent / 100);
        const stopDistance = Math.abs(entryPrice - stopLoss);

        if (stopDistance <= 0) {
            if (signalId) {
                this.finalizeSignalWithoutEntry(signalId, 'REJECTED', 'INVALID_STOP_DISTANCE');
            }
            return;
        }

        const riskBasedQuantity = riskPerTrade / stopDistance;
        const maxPositionNotional = this.balance * this.config.risk.defaultLeverage;
        const maxAffordableQuantity = maxPositionNotional / entryPrice;
        const quantity = Math.min(riskBasedQuantity, maxAffordableQuantity);

        if (quantity <= 0) {
            if (signalId) {
                this.finalizeSignalWithoutEntry(signalId, 'REJECTED', 'ZERO_QUANTITY');
            }
            return;
        }

        const commission = (entryPrice * quantity) * this.config.execution.commission;
        this.balance -= commission;

        this.posManager.open(symbol, side, entryPrice, quantity, this.config.risk.defaultLeverage, candle.timestamp, stopLoss, takeProfit);
        if (signalId) {
            this.markSignalExecuted(signalId, candle.timestamp, entryPrice, balanceBefore, quantity, stopLoss, takeProfit);
            this.activeSignalContexts.set(symbol, {
                signalId,
                entryTimestamp: candle.timestamp,
                entryPrice,
                stopPrice: stopLoss,
                quantity
            });
        }
        this.tradeLogContexts.set(symbol, {
            direction: side,
            symbol,
            setupType: decision.reason || 'UNKNOWN',
            sideDecision: decision.action,
            balanceBefore,
            entryTimestamp: candle.timestamp,
            entryPrice,
            quantity,
            stopPrice: stopLoss,
            takeProfitPrice: takeProfit
        });

        this.logTradeEntry(symbol);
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
        const pnlPctSimple = (netPnl / (pos.entryPrice * pos.quantity)) * 100;

        this.balance += netPnl;
        const activeSignal = this.activeSignalContexts.get(symbol);
        if (activeSignal) {
            this.markSignalClosed(activeSignal, candle.timestamp, price, reason, netPnl, pnlPctSimple, (pos.entryPrice * quantity * this.config.execution.commission) + exitFee);
            this.activeSignalContexts.delete(symbol);
        }
        this.logTradeExit(symbol, candle.timestamp, price, reason, netPnl, (pos.entryPrice * quantity * this.config.execution.commission) + exitFee);
        this.tradeLogContexts.delete(symbol);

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
            signalDataset: this.signalDataset,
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

    private isEntryDecision(decision: StrategyDecision): boolean {
        return decision.action === 'OPEN_LONG'
            || decision.action === 'OPEN_SHORT'
            || decision.action === 'FLIP_TO_LONG'
            || decision.action === 'FLIP_TO_SHORT';
    }

    private recordSignalCandidate(context: StrategyContext, decision: StrategyDecision): string {
        const signalId = `sig_${++this.signalSequence}`;
        const side: 'LONG' | 'SHORT' = decision.action.includes('SHORT') ? 'SHORT' : 'LONG';
        const atr = context.indicators.atr;
        const bb = context.indicators.bb;
        const signalPrice = decision.price;
        const stopPrice = decision.stopLossPrice ?? null;
        const takeProfitPrice = decision.takeProfitPrice ?? null;
        const stopDistance = stopPrice !== null ? Math.abs(signalPrice - stopPrice) : null;
        const targetDistance = takeProfitPrice !== null ? Math.abs(takeProfitPrice - signalPrice) : null;
        const bodyToAtr = atr && atr > 0 ? Math.abs(context.currentCandle.close - context.currentCandle.open) / atr : null;
        const bbBreakDistanceAtr = atr && atr > 0 && bb
            ? (side === 'LONG'
                ? (context.currentCandle.close - bb.upper) / atr
                : (bb.lower - context.currentCandle.close) / atr)
            : null;
        const nearestLevels = context.indicators.nearestLevels;
        const supportDistancePct = nearestLevels?.support != null
            ? (signalPrice - nearestLevels.support) / signalPrice
            : null;
        const resistanceDistancePct = nearestLevels?.resistance != null
            ? (nearestLevels.resistance - signalPrice) / signalPrice
            : null;

        const row: SignalDatasetRow = {
            signalId,
            symbol: context.symbol,
            side,
            status: 'PENDING',
            setupType: decision.reason || 'UNKNOWN',
            signalTimestamp: decision.timestamp,
            signalPrice,
            entryTimestamp: null,
            entryPrice: null,
            exitTimestamp: null,
            exitPrice: null,
            exitReason: null,
            htfTrend: context.indicators.htfTrend.trend,
            htfTradable: context.indicators.htfTradable,
            isCompression: context.indicators.isCompression,
            impulse: context.indicators.impulse,
            atr,
            atrPct: atr != null && signalPrice !== 0 ? atr / signalPrice : null,
            adx: context.indicators.adx,
            bbWidth: bb?.width ?? null,
            bbBreakDistanceAtr,
            volumeRatio: context.indicators.volume.ratio,
            volumeSpike: Boolean(context.indicators.volume.isSpiked),
            bodyToAtr,
            supportDistancePct,
            resistanceDistancePct,
            stopPrice,
            takeProfitPrice,
            stopDistancePct: stopDistance != null && signalPrice !== 0 ? stopDistance / signalPrice : null,
            targetDistancePct: targetDistance != null && signalPrice !== 0 ? targetDistance / signalPrice : null,
            riskReward: stopDistance && targetDistance ? targetDistance / stopDistance : null,
            balanceAtSignal: context.accountBalance,
            balanceBeforeEntry: null,
            quantity: null,
            fees: null,
            pnl: null,
            pnlPct: null,
            holdingBars: null,
            holdingMinutes: null,
            realizedR: null,
            rejectionReason: null
        };

        this.signalDatasetIndex.set(signalId, this.signalDataset.length);
        this.signalDataset.push(row);
        return signalId;
    }

    private markSignalExecuted(
        signalId: string,
        entryTimestamp: number,
        entryPrice: number,
        balanceBeforeEntry: number,
        quantity: number,
        stopPrice: number,
        takeProfitPrice: number
    ) {
        this.updateSignalRow(signalId, row => {
            row.status = 'EXECUTED';
            row.entryTimestamp = entryTimestamp;
            row.entryPrice = entryPrice;
            row.balanceBeforeEntry = balanceBeforeEntry;
            row.quantity = quantity;
            row.stopPrice = stopPrice;
            row.takeProfitPrice = takeProfitPrice;
            row.stopDistancePct = entryPrice !== 0 ? Math.abs(entryPrice - stopPrice) / entryPrice : null;
            row.targetDistancePct = entryPrice !== 0 ? Math.abs(takeProfitPrice - entryPrice) / entryPrice : null;
            row.riskReward = stopPrice !== entryPrice
                ? Math.abs(takeProfitPrice - entryPrice) / Math.abs(entryPrice - stopPrice)
                : null;
        });
    }

    private finalizeSignalWithoutEntry(
        signalId: string,
        status: 'CANCELLED' | 'REJECTED',
        rejectionReason: string
    ) {
        this.updateSignalRow(signalId, row => {
            row.status = status;
            row.rejectionReason = rejectionReason;
        });
    }

    private markSignalClosed(
        activeSignal: ActiveSignalTradeContext,
        exitTimestamp: number,
        exitPrice: number,
        exitReason: string,
        pnl: number,
        pnlPct: number,
        fees: number
    ) {
        this.updateSignalRow(activeSignal.signalId, row => {
            row.status = 'CLOSED';
            row.exitTimestamp = exitTimestamp;
            row.exitPrice = exitPrice;
            row.exitReason = exitReason;
            row.fees = fees;
            row.pnl = pnl;
            row.pnlPct = pnlPct;
            row.holdingBars = Math.max(1, Math.round((exitTimestamp - activeSignal.entryTimestamp) / this.parseTimeframeMs(this.config.timeframe)));
            row.holdingMinutes = Math.round((exitTimestamp - activeSignal.entryTimestamp) / 60000);
            const initialRisk = Math.abs(activeSignal.entryPrice - activeSignal.stopPrice) * activeSignal.quantity;
            row.realizedR = initialRisk > 0 ? pnl / initialRisk : null;
        });
    }

    private trimWindow(history: Candle[], maxLength: number) {
        if (history.length > maxLength) {
            history.splice(0, history.length - maxLength);
        }
    }

    private updateSignalRow(signalId: string, updater: (row: SignalDatasetRow) => void) {
        const index = this.signalDatasetIndex.get(signalId);
        if (index === undefined) return;
        updater(this.signalDataset[index]);
    }

    private logTradeEntry(symbol: string) {
        if (!this.config.backtest.logTradeEvents) return;

        const ctx = this.tradeLogContexts.get(symbol);
        if (!ctx) return;

        console.log(
            `${this.formatLogTimestamp(ctx.entryTimestamp)} 🚀 ${ctx.direction} ${ctx.symbol} | setup=${ctx.setupType} | decision=${ctx.sideDecision} | qty=${ctx.quantity.toFixed(6)} | stop=${ctx.stopPrice.toFixed(6)} | take=${ctx.takeProfitPrice.toFixed(6)} | entry=${ctx.entryPrice.toFixed(6)} | balance=${ctx.balanceBefore.toFixed(6)}`
        );
    }

    private logTradeExit(
        symbol: string,
        exitTimestamp: number,
        exitPrice: number,
        exitReason: string,
        pnl: number,
        fees: number
    ) {
        if (!this.config.backtest.logTradeEvents) return;

        const ctx = this.tradeLogContexts.get(symbol);
        if (!ctx) return;

        const resultTag = pnl > 0 ? '✅' : '❌';

        console.log(
            `${this.formatLogTimestamp(exitTimestamp)} ${resultTag} ${ctx.direction} ${ctx.symbol} | reason=${exitReason} | decision=${ctx.sideDecision} | entry=${ctx.entryPrice.toFixed(6)} | exit=${exitPrice.toFixed(6)} | pnl=${this.formatColoredPnl(pnl)} | fees=${fees.toFixed(6)} | balance=${this.balance.toFixed(6)}`
        );
    }

    private formatLogTimestamp(timestamp: number): string {
        return new Date(timestamp).toISOString().replace('T', ' ').split('.')[0];
    }

    private formatColoredPnl(pnl: number): string {
        const color = pnl > 0 ? COLORS.GREEN : COLORS.RED;
        const sign = pnl > 0 ? '+' : '';
        return `${color}${sign}${pnl.toFixed(6)}${COLORS.RESET}`;
    }

    private parseTimeframeMs(timeframe: string): number {
        const unit = timeframe.slice(-1);
        const value = Number.parseInt(timeframe.slice(0, -1), 10);
        const multipliers: Record<string, number> = {
            m: 60 * 1000,
            h: 60 * 60 * 1000,
            d: 24 * 60 * 60 * 1000,
            w: 7 * 24 * 60 * 60 * 1000
        };
        return value * (multipliers[unit] ?? 60 * 1000);
    }

}
