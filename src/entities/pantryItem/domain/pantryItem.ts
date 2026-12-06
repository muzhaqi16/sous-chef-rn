import type { ExpiryKind } from '#domain/expiry';
import type { Measure } from '#domain/measure';
import type { Money } from '#domain/money';
import type { CountedUnit, Unit } from '#entities/unit/domain/unit';

/** Where a batch stands: still in use, used up, or thrown out. */
export type BatchStatus = 'ACTIVE' | 'DEPLETED' | 'WASTED';

/** A stack in a pantry: one food, held in its own unit. */
export interface PantryItem {
  id: string;
  itemName: string;
  quantity: number;
  unit: Unit;
  /** A count multiple the stack reads in where it comes out whole (1 doz). */
  displayUnit: CountedUnit | null;
  netWeightUnit: Unit | null;
  portionUnitId: string | null;
  amountLeft: Measure;
  displayAmount: { quantity: number; unit: { id: string } };
  remaining: Measure | null;
  remainingNetWeight: number | null;
  lastUsedAt: string | null;
}

/** One purchase of a stack, used and dated on its own. */
export interface PantryItemBatch {
  id: string;
  pantryItemId: string;
  batchNumber: number;
  quantity: number;
  status: BatchStatus;
  isOpened: boolean;
  expiresOn: string | null;
  expiryKind: ExpiryKind | null;
  expiresAtIsManual: boolean;
  netWeight: number | null;
  packageSize: Measure | null;
  remaining: Measure | null;
  remainingNetWeight: number | null;
  store: { name: string } | null;
  costPerUnit: Money | null;
  depletedAt: string | null;
  notes: string | null;
}
