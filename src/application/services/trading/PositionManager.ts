import { Position, Candle } from '../../../domain/types';

/**
 * PositionManager - Handles tracking and state of active trades.
 * 
 * DESIGN RATIONALE:
 * 1. SINGLE POSITION PER SYMBOL: Enforces futures-style one-way mode or hedge mode isolation.
 * 2. STATEFUL: Maintains current exposure and entry details.
 * 3. EXTENSIBLE: Supports partial closures by adjusting quantity.
 */
export class PositionManager {
    private activePositions: Map<string, Position> = new Map();

    /**
     * Gets the active position for a symbol.
     */
    getPosition(symbol: string): Position | null {
        return this.activePositions.get(symbol) || null;
    }

    /**
     * Opens a new position.
     */
    open(
        symbol: string,
        side: 'LONG' | 'SHORT',
        price: number,
        quantity: number,
        leverage: number,
        timestamp: number,
        stopLoss: number = 0,
        takeProfit: number = 0
    ): Position {
        const existing = this.activePositions.get(symbol);

        if (existing) {
            throw new Error(`Position already exists for ${symbol}. Use close() or update logic.`);
        }

        const position: Position = {
            id: `pos_${Math.random().toString(36).substr(2, 9)}`,
            symbol,
            side,
            entryPrice: price,
            quantity,
            leverage,
            stopLoss,
            takeProfit,
            entryTime: timestamp,
            status: 'OPEN'
        };

        this.activePositions.set(symbol, position);
        return position;
    }

    /**
     * Closes a position partially or fully.
     * 
     * @param symbol Symbol to close
     * @param quantityToClose How much to close. If >= current quantity, fully closes.
     * @returns The closed portion details or null if no position.
     */
    close(symbol: string, quantityToClose: number): { closedQuantity: number, position: Position } | null {
        const pos = this.activePositions.get(symbol);
        if (!pos) return null;

        if (quantityToClose >= pos.quantity) {
            // Full close
            this.activePositions.delete(symbol);
            return { closedQuantity: pos.quantity, position: pos };
        } else {
            // Partial close
            const closedPortion = { ...pos, quantity: quantityToClose };
            pos.quantity -= quantityToClose;
            return { closedQuantity: quantityToClose, position: closedPortion };
        }
    }

    /**
     * Checks if we have an open position for the symbol.
     */
    hasPosition(symbol: string): boolean {
        return this.activePositions.has(symbol);
    }

    /**
     * Lists all currently open positions.
     */
    getAllPositions(): Position[] {
        return Array.from(this.activePositions.values());
    }
}
