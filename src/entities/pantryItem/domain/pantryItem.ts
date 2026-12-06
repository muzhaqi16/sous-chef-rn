import type { ExpiryKind } from '#domain/expiry';
import type { Amount, Measure } from '#domain/measure';
import type { Money } from '#domain/money';
import type { CountedUnit, Unit } from '#entities/unit/domain/unit';

/** Where a batch stands: still in use, used up, or thrown out. */
export type BatchStatus = 'ACTIVE' | 'DEPLETED' | 'WASTED';

/** A stack in a pantry: one food, held in its own unit. */
export interface PantryItem {
  readonly id: string;
  readonly name: string;
  readonly quantity: number;
  readonly unit: Unit;
  /** A count multiple the stack reads in where it comes out whole (1 doz). */
  readonly displayUnit: CountedUnit | null;
  readonly netWeightUnit: Unit | null;
  readonly portionUnitId: string | null;
  readonly amountLeft: Measure;
  /** The amount as the stack shows it, in its display unit when it has one. */
  readonly displayAmount: Amount;
  readonly remaining: Measure | null;
  readonly remainingNetWeight: number | null;
  readonly lastUsedAt: string | null;
}

/** One purchase of a stack, used and dated on its own. */
export interface PantryItemBatch {
  readonly id: string;
  readonly pantryItemId: string;
  readonly batchNumber: number;
  readonly quantity: number;
  readonly status: BatchStatus;
  readonly isOpened: boolean;
  readonly expiresOn: string | null;
  readonly expiryKind: ExpiryKind | null;
  readonly expiresAtIsManual: boolean;
  readonly netWeight: number | null;
  readonly packageSize: Measure | null;
  readonly remaining: Measure | null;
  readonly remainingNetWeight: number | null;
  readonly storeName: string | null;
  readonly costPerUnit: Money | null;
  readonly totalCost: Money | null;
  /** The day of its purchase (a receipt's printed one), when one is known. */
  readonly purchasedOn: string | null;
  readonly createdAt: string;
  readonly depletedAt: string | null;
  readonly notes: string | null;
}
