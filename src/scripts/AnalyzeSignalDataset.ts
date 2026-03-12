import * as fs from 'fs';
import * as path from 'path';

type SignalStatus = 'PENDING' | 'EXECUTED' | 'CANCELLED' | 'REJECTED' | 'CLOSED';
type SignalSide = 'LONG' | 'SHORT';

interface SignalRow {
    signalId: string;
    symbol: string;
    side: SignalSide;
    status: SignalStatus;
    setupType: string;
    signalTimestamp: number;
    signalPrice: number;
    entryTimestamp: number | null;
    entryPrice: number | null;
    exitTimestamp: number | null;
    exitPrice: number | null;
    exitReason: string | null;
    htfTrend: 'UP' | 'DOWN' | 'NEUTRAL';
    htfTradable: boolean;
    isCompression: boolean;
    impulse: 'LONG' | 'SHORT' | 'NONE';
    atr: number | null;
    atrPct: number | null;
    adx: number | null;
    bbWidth: number | null;
    bbBreakDistanceAtr: number | null;
    volumeRatio: number;
    volumeSpike: boolean;
    bodyToAtr: number | null;
    supportDistancePct: number | null;
    resistanceDistancePct: number | null;
    stopPrice: number | null;
    takeProfitPrice: number | null;
    stopDistancePct: number | null;
    targetDistancePct: number | null;
    riskReward: number | null;
    balanceAtSignal: number;
    balanceBeforeEntry: number | null;
    quantity: number | null;
    fees: number | null;
    pnl: number | null;
    pnlPct: number | null;
    holdingBars: number | null;
    holdingMinutes: number | null;
    realizedR: number | null;
    rejectionReason: string | null;
}

interface QuantileBucket {
    label: string;
    count: number;
    winRate: number;
    avgPnl: number;
    avgRealizedR: number;
    pnlSum: number;
}

interface FeatureRanking {
    feature: keyof SignalRow;
    nonNull: number;
    bestBucket: QuantileBucket;
    worstBucket: QuantileBucket;
    pnlEdge: number;
    realizedREdge: number;
}

const NUMERIC_FEATURES: Array<keyof SignalRow> = [
    'atrPct',
    'adx',
    'bbWidth',
    'bbBreakDistanceAtr',
    'volumeRatio',
    'bodyToAtr',
    'supportDistancePct',
    'resistanceDistancePct',
    'stopDistancePct',
    'targetDistancePct',
    'riskReward'
];

function main() {
    const csvPath = resolveDatasetPath(process.argv[2]);
    const csv = fs.readFileSync(csvPath, 'utf8');
    const rows = parseCsv(csv).map(toSignalRow);
    const closedRows = rows.filter(row => row.status === 'CLOSED' && row.pnl !== null);

    console.log(`Dataset: ${csvPath}`);
    console.log(`Rows: ${rows.length}`);
    console.log(`Closed signals: ${closedRows.length}`);
    console.log(`Cancelled/Rejected: ${rows.filter(row => row.status === 'CANCELLED' || row.status === 'REJECTED').length}`);
    console.log('');

    printOverallSummary(closedRows);
    printCategoricalSummary(closedRows);
    printFeatureRanking(closedRows);
}

function resolveDatasetPath(cliArg?: string): string {
    if (cliArg) {
        const explicit = path.isAbsolute(cliArg) ? cliArg : path.resolve(process.cwd(), cliArg);
        if (!fs.existsSync(explicit)) {
            throw new Error(`Dataset not found: ${explicit}`);
        }
        return explicit;
    }

    const reportsDir = path.resolve(process.cwd(), 'reports');
    const datasets = fs.readdirSync(reportsDir)
        .filter(name => name.startsWith('signal_dataset_') && name.endsWith('.csv'))
        .map(name => ({
            name,
            fullPath: path.join(reportsDir, name),
            mtimeMs: fs.statSync(path.join(reportsDir, name)).mtimeMs
        }))
        .sort((left, right) => right.mtimeMs - left.mtimeMs);

    if (datasets.length === 0) {
        throw new Error(`No signal_dataset_*.csv found in ${reportsDir}`);
    }

    return datasets[0].fullPath;
}

function parseCsv(csv: string): Record<string, string>[] {
    const lines = csv.split(/\r?\n/).filter(Boolean);
    if (lines.length === 0) return [];

    const headers = parseCsvLine(lines[0]);
    return lines.slice(1).map(line => {
        const values = parseCsvLine(line);
        const record: Record<string, string> = {};
        for (let i = 0; i < headers.length; i++) {
            record[headers[i]] = values[i] ?? '';
        }
        return record;
    });
}

function parseCsvLine(line: string): string[] {
    const values: string[] = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
        const char = line[i];
        const next = line[i + 1];

        if (char === '"') {
            if (inQuotes && next === '"') {
                current += '"';
                i++;
            } else {
                inQuotes = !inQuotes;
            }
            continue;
        }

        if (char === ',' && !inQuotes) {
            values.push(current);
            current = '';
            continue;
        }

        current += char;
    }

    values.push(current);
    return values;
}

function toSignalRow(raw: Record<string, string>): SignalRow {
    return {
        signalId: raw.signalId,
        symbol: raw.symbol,
        side: raw.side as SignalSide,
        status: raw.status as SignalStatus,
        setupType: raw.setupType,
        signalTimestamp: toNumber(raw.signalTimestamp) ?? 0,
        signalPrice: toNumber(raw.signalPrice) ?? 0,
        entryTimestamp: toNumber(raw.entryTimestamp),
        entryPrice: toNumber(raw.entryPrice),
        exitTimestamp: toNumber(raw.exitTimestamp),
        exitPrice: toNumber(raw.exitPrice),
        exitReason: toNullableString(raw.exitReason),
        htfTrend: raw.htfTrend as SignalRow['htfTrend'],
        htfTradable: toBoolean(raw.htfTradable),
        isCompression: toBoolean(raw.isCompression),
        impulse: raw.impulse as SignalRow['impulse'],
        atr: toNumber(raw.atr),
        atrPct: toNumber(raw.atrPct),
        adx: toNumber(raw.adx),
        bbWidth: toNumber(raw.bbWidth),
        bbBreakDistanceAtr: toNumber(raw.bbBreakDistanceAtr),
        volumeRatio: toNumber(raw.volumeRatio) ?? 0,
        volumeSpike: toBoolean(raw.volumeSpike),
        bodyToAtr: toNumber(raw.bodyToAtr),
        supportDistancePct: toNumber(raw.supportDistancePct),
        resistanceDistancePct: toNumber(raw.resistanceDistancePct),
        stopPrice: toNumber(raw.stopPrice),
        takeProfitPrice: toNumber(raw.takeProfitPrice),
        stopDistancePct: toNumber(raw.stopDistancePct),
        targetDistancePct: toNumber(raw.targetDistancePct),
        riskReward: toNumber(raw.riskReward),
        balanceAtSignal: toNumber(raw.balanceAtSignal) ?? 0,
        balanceBeforeEntry: toNumber(raw.balanceBeforeEntry),
        quantity: toNumber(raw.quantity),
        fees: toNumber(raw.fees),
        pnl: toNumber(raw.pnl),
        pnlPct: toNumber(raw.pnlPct),
        holdingBars: toNumber(raw.holdingBars),
        holdingMinutes: toNumber(raw.holdingMinutes),
        realizedR: toNumber(raw.realizedR),
        rejectionReason: toNullableString(raw.rejectionReason)
    };
}

function toNumber(value: string): number | null {
    if (value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}

function toBoolean(value: string): boolean {
    return value.toLowerCase() === 'true';
}

function toNullableString(value: string): string | null {
    return value === '' ? null : value;
}

function printOverallSummary(rows: SignalRow[]) {
    const wins = rows.filter(row => (row.pnl ?? 0) > 0).length;
    const pnlSum = sum(rows.map(row => row.pnl ?? 0));
    const avgPnl = rows.length > 0 ? pnlSum / rows.length : 0;
    const avgRealizedR = average(rows.map(row => row.realizedR).filter(isNumber));

    console.log('Overall');
    console.log(`  Win rate: ${(rows.length > 0 ? (wins / rows.length) * 100 : 0).toFixed(2)}%`);
    console.log(`  Avg pnl: ${avgPnl.toFixed(4)} USDT`);
    console.log(`  Avg realized R: ${avgRealizedR.toFixed(4)}`);
    console.log(`  Net pnl: ${pnlSum.toFixed(4)} USDT`);
    console.log('');
}

function printCategoricalSummary(rows: SignalRow[]) {
    console.log('By Side');
    for (const side of ['LONG', 'SHORT'] as const) {
        const sideRows = rows.filter(row => row.side === side);
        if (sideRows.length === 0) continue;
        console.log(`  ${side}: trades=${sideRows.length}, winRate=${formatPct(winRate(sideRows))}, avgPnl=${average(sideRows.map(row => row.pnl ?? 0)).toFixed(4)}, avgR=${average(sideRows.map(row => row.realizedR).filter(isNumber)).toFixed(4)}`);
    }
    console.log('');

    console.log('By Setup');
    const setups = groupBy(rows, row => row.setupType);
    for (const [setup, setupRows] of setups.entries()) {
        console.log(`  ${setup}: trades=${setupRows.length}, winRate=${formatPct(winRate(setupRows))}, avgPnl=${average(setupRows.map(row => row.pnl ?? 0)).toFixed(4)}, netPnl=${sum(setupRows.map(row => row.pnl ?? 0)).toFixed(4)}`);
    }
    console.log('');
}

function printFeatureRanking(rows: SignalRow[]) {
    const rankings = NUMERIC_FEATURES
        .map(feature => analyzeFeature(rows, feature))
        .filter((ranking): ranking is FeatureRanking => ranking !== null)
        .sort((left, right) => Math.abs(right.realizedREdge) - Math.abs(left.realizedREdge));

    console.log('Feature Ranking (by quantile edge in realized R)');
    for (const ranking of rankings) {
        console.log(
            `  ${String(ranking.feature)}: edgeR=${formatSigned(ranking.realizedREdge, 4)}, edgePnl=${formatSigned(ranking.pnlEdge, 4)}, samples=${ranking.nonNull}`
        );
        console.log(
            `    best=${ranking.bestBucket.label} -> winRate=${formatPct(ranking.bestBucket.winRate)}, avgPnl=${formatSigned(ranking.bestBucket.avgPnl, 4)}, avgR=${formatSigned(ranking.bestBucket.avgRealizedR, 4)}`
        );
        console.log(
            `    worst=${ranking.worstBucket.label} -> winRate=${formatPct(ranking.worstBucket.winRate)}, avgPnl=${formatSigned(ranking.worstBucket.avgPnl, 4)}, avgR=${formatSigned(ranking.worstBucket.avgRealizedR, 4)}`
        );
    }
}

function analyzeFeature(rows: SignalRow[], feature: keyof SignalRow): FeatureRanking | null {
    const valid = rows
        .map(row => ({ row, value: row[feature] }))
        .filter((item): item is { row: SignalRow; value: number } => typeof item.value === 'number' && Number.isFinite(item.value));

    if (valid.length < 25) {
        return null;
    }

    valid.sort((left, right) => left.value - right.value);
    const bucketCount = Math.min(5, Math.max(2, Math.floor(valid.length / 20)));
    const buckets: QuantileBucket[] = [];

    for (let i = 0; i < bucketCount; i++) {
        const start = Math.floor((i * valid.length) / bucketCount);
        const end = Math.floor(((i + 1) * valid.length) / bucketCount);
        const bucketRows = valid.slice(start, end);
        if (bucketRows.length === 0) continue;

        const first = bucketRows[0].value;
        const last = bucketRows[bucketRows.length - 1].value;
        const rowsOnly = bucketRows.map(item => item.row);
        buckets.push({
            label: `${first.toFixed(4)}..${last.toFixed(4)}`,
            count: rowsOnly.length,
            winRate: winRate(rowsOnly),
            avgPnl: average(rowsOnly.map(row => row.pnl ?? 0)),
            avgRealizedR: average(rowsOnly.map(row => row.realizedR).filter(isNumber)),
            pnlSum: sum(rowsOnly.map(row => row.pnl ?? 0))
        });
    }

    if (buckets.length < 2) return null;

    const bestBucket = buckets.reduce((best, current) => current.avgRealizedR > best.avgRealizedR ? current : best);
    const worstBucket = buckets.reduce((worst, current) => current.avgRealizedR < worst.avgRealizedR ? current : worst);

    return {
        feature,
        nonNull: valid.length,
        bestBucket,
        worstBucket,
        pnlEdge: bestBucket.avgPnl - worstBucket.avgPnl,
        realizedREdge: bestBucket.avgRealizedR - worstBucket.avgRealizedR
    };
}

function groupBy<T>(rows: T[], keyFn: (row: T) => string): Map<string, T[]> {
    const groups = new Map<string, T[]>();
    for (const row of rows) {
        const key = keyFn(row);
        const existing = groups.get(key) ?? [];
        existing.push(row);
        groups.set(key, existing);
    }
    return groups;
}

function average(values: number[]): number {
    return values.length > 0 ? sum(values) / values.length : 0;
}

function sum(values: number[]): number {
    return values.reduce((total, value) => total + value, 0);
}

function winRate(rows: SignalRow[]): number {
    return rows.length > 0 ? rows.filter(row => (row.pnl ?? 0) > 0).length / rows.length : 0;
}

function formatPct(rate: number): string {
    return `${(rate * 100).toFixed(2)}%`;
}

function formatSigned(value: number, digits: number): string {
    const sign = value >= 0 ? '+' : '';
    return `${sign}${value.toFixed(digits)}`;
}

function isNumber(value: number | null): value is number {
    return value !== null && Number.isFinite(value);
}

main();
