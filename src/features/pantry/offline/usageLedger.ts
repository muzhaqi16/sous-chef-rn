import { moneyOf } from '#entities/currency/moneyData';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import { asPackagesOrPieces } from '#entities/pantryItem/domain/stackAmount';
import { writtenNote } from '#entities/pantryItem/domain/stockCount';
import { measureIn, type UnitIndex } from '#entities/unit/unitData';
import type { GetPantryItemUsageHistoryQuery } from '#features/pantry/graphql/pantry.generated';
import type { UsageRecord } from '#features/pantry/types';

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

interface LedgerReading {
  /** The stack the rows are of; null where the phone does not hold it. */
  stack: PantryItem | null;
  units: UnitIndex;
  /** Who recorded a row. */
  nameOf: (userId: string) => string | null;
}

/** A ledger row as a history shows it. */
export const toUsageRecord = (
  row: LedgerRow,
  { stack, units, nameOf }: LedgerReading,
): UsageRecord => {
  const { value, unitId } = row.quantityUsed;
  const moved =
    stack && stack.unitId === unitId
      ? asPackagesOrPieces(value, stack)
      : { quantity: value, unitId };
  return {
    id: row.id,
    usedAt: row.usedAt,
    quantityUsed: moved.quantity,
    purpose: row.purpose,
    adjustmentKind: row.adjustmentKind ?? null,
    usageUnit: units.get(moved.unitId) ?? null,
    who: row.usedBy ? nameOf(row.usedBy.id) : null,
    note: noteOf(row),
    wasteReason: row.wasteReason ?? null,
    totalCost: row.totalPrice ? moneyOf(row.totalPrice) : null,
    statedAmount: row.statedAmount ? measureIn(units, row.statedAmount) : null,
    isEstimated: row.isEstimated,
  };
};
