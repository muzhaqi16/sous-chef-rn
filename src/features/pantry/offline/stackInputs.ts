import {
  settleMutation,
  type SettleOptions,
} from '#apollo/utils/settleMutation';
import { PANTRY_ITEM_TABLE } from '#entities/pantryItem/pantryRows.generated';
import {
  measurementProfileInputOf,
  stockAmountInputOf,
} from '#entities/pantryItem/stockAmountInput';
import {
  currencyAmountInputOf,
  unitPriceInputOf,
} from '#entities/currency/moneyInput';
import { PIECE_REF } from '#entities/unit/domain/unit';
import { unitRefInputOf } from '#entities/unit/unitRefInput';
import type {
  MeasurementProfile,
  PackageSize,
  StockAmount,
} from '#domain/stockAmount';
import type {
  QuantityInput,
  RestockPantryItemInput,
  StockAmountInput,
  UnitRefInput,
  UsageAmountInput,
} from '#graphql/generated/schemaTypes';
import type { Money } from '#domain/money';
import { heldRow } from '#replica/useRow';

/** An amount on a stack whose unit the server has not named yet. */
class UnnamedUnitError extends Error {
  constructor() {
    super('PantryItem: no held unit to state on this amount');
    this.name = 'UnnamedUnitError';
  }
}

/** A write whose amount no held unit can state: it fails unsent. */
export const unnamedUnit = (settle: SettleOptions) =>
  settleMutation(() => Promise.reject(new UnnamedUnitError()), settle);

/**
 * The unit a held stack's own amount is in, as a write states it. Null where
 * the device holds no stack, or one whose unit the server has not named yet.
 */
export function heldTrackingUnitOf(pantryItemId: string): UnitRefInput | null {
  const row = heldRow(PANTRY_ITEM_TABLE, pantryItemId);
  return row && unitRefInputOf(row.trackingUnit);
}

/**
 * What a restock paid, as sent: its price for one of the unit its amount names
 * (a package for packages, which name none in the stack's own unit), and its
 * total, which the server records exactly.
 */
export const restockPriceOf = (
  pantryItemId: string,
  { costPerUnit, totalCost }: { costPerUnit?: Money; totalCost?: Money },
  amount: StockAmountInput,
): Pick<RestockPantryItemInput, 'unitPrice' | 'totalPrice'> => ({
  ...(costPerUnit && {
    unitPrice: unitPriceInputOf(
      costPerUnit,
      unitNamedBy(amount) ?? heldTrackingUnitOf(pantryItemId) ?? PIECE_REF,
    ),
  }),
  ...(totalCost && { totalPrice: currencyAmountInputOf(totalCost) }),
});

/** The unit an amount names: its measured unit, else its packages'. */
export const unitNamedBy = (amount: StockAmountInput) =>
  amount.measured?.unit ?? amount.packages?.unit;

/** A restock's portion definition under the API's names. */
export const restockProfileInputOf = (profile: MeasurementProfile) =>
  measurementProfileInputOf(profile);

/**
 * What a restock of a stack records, its unit stated: an amount naming none is
 * in the stack's tracking unit. Null where it names none and the device holds
 * no unit to state; packages, or an amount naming its unit, need none held.
 */
export function restockAmountInputOf(
  pantryItemId: string,
  amount: StockAmount,
): StockAmountInput | null {
  const landsIn = heldTrackingUnitOf(pantryItemId);
  if (landsIn) return stockAmountInputOf(amount, landsIn);
  if (amount.measured && !amount.measured.unitId) return null;
  // `stockAmountInputOf` reads no `landsIn` for packages or a named unit.
  return stockAmountInputOf(amount, PIECE_REF);
}

/**
 * How much a use takes: everything `whole` names, else `quantity` in the unit
 * picked or the stack's own. Null where neither unit is held.
 */
export function usageAmountInputOf(
  pantryItemId: string,
  {
    quantity,
    unitId,
    whole,
  }: { quantity: number; unitId?: string; whole: boolean },
): UsageAmountInput | null {
  if (whole) return { isWholeStack: true };
  const unit = unitId ? { id: unitId } : heldTrackingUnitOf(pantryItemId);
  return unit && { measured: { value: quantity, unit } };
}

/** One package's net content as a write states it, in its own unit. */
export const packageSizeInputOf = ({
  netWeight,
  netWeightUnitId,
}: PackageSize): QuantityInput => ({
  value: netWeight,
  unit: { id: netWeightUnitId },
});
