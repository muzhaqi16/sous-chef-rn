import { moneyOf } from '#entities/currency/moneyData';
import { writtenNote } from '#entities/pantryItem/domain/stockCount';
import { measureIn, type UnitIndex } from '#entities/unit/unitData';
import type { GetPantryItemUsageHistoryQuery } from '#features/pantry/graphql/pantry.generated';
import type { UsageRecord } from '#features/pantry/types';
import { heldEntry } from '#utils/heldEntry';

type LedgerRow = NonNullable<
  GetPantryItemUsageHistoryQuery['pantryItem']
>['usageRecordsConnection']['edges'][number]['node'];

/** What a person wrote on a row; a correction the server made has its own text. */
const noteOf = ({
  adjustmentKind,
  adjustmentReason,
  notes,
}: LedgerRow): string | null => {
  if (!adjustmentKind) return writtenNote(notes);
  return adjustmentKind === 'USER' ? writtenNote(adjustmentReason) : null;
};

/** A ledger row as a history shows it; `nameOf` says who recorded it. */
export const toUsageRecord = (
  row: LedgerRow,
  units: UnitIndex,
  nameOf: (userId: string) => string | null,
): UsageRecord => ({
  id: row.id,
  usedAt: row.usedAt,
  quantityUsed: row.quantityUsed.value,
  purpose: row.purpose,
  adjustmentKind: row.adjustmentKind ?? null,
  usageUnit: heldEntry(units, row.quantityUsed.unit),
  who: row.usedBy ? nameOf(row.usedBy.id) : null,
  note: noteOf(row),
  wasteReason: row.wasteReason ?? null,
  totalCost: row.totalPrice ? moneyOf(row.totalPrice) : null,
  statedAmount: row.statedAmount ? measureIn(units, row.statedAmount) : null,
  isEstimated: row.isEstimated,
});
