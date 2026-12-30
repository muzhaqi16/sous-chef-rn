import type { Measure } from '#domain/measure';
import { measureIn, type UnitIndex, unitRef } from '#entities/unit/unitData';
import {
  SHOPPING_LIST_ITEM_DEFAULTS,
  type ShoppingListItemFields,
} from './listRows.generated';

export type LineQuantity = NonNullable<ShoppingListItemFields['quantity']>;

/** What a line's row states in the line's unit. */
export type LineFigures = Pick<
  ShoppingListItemFields,
  'quantity' | 'priceEstimate' | 'purchaseInfo'
>;

/**
 * The amount a write on the device shows: `held` while it states the same
 * figure, else `value` in `unitId` ('' for one not named by id) with its
 * readings unread. Only the server reads an amount in each system.
 */
export const localLineQuantity = (
  held: LineQuantity | null,
  value: number,
  unitId: string,
): LineQuantity =>
  held?.value === value && held.unitId === unitId
    ? held
    : {
        ...SHOPPING_LIST_ITEM_DEFAULTS.records.quantity,
        value,
        unitId,
        unit: unitRef(unitId),
      };

/** The server's readings name a unit; those a write on the device left unread name none. */
const hasReadings = (quantity: LineQuantity) =>
  quantity.metric.unitId !== '' && quantity.imperial.unitId !== '';

/** A line's amount with the server's readings in both systems; null until it has them. */
export const measureOf = (
  quantity: LineQuantity,
  units: UnitIndex,
): Measure | null =>
  hasReadings(quantity) ? measureIn(units, quantity) : null;

/**
 * The unit a line is in, by id: its amount's, else the one what was bought or a
 * price is stated in, which is the line's too. Null for none, or one named only
 * by name here.
 */
export const lineUnitIdOf = ({
  quantity,
  purchaseInfo: { purchasedQuantity, unitPrice: paid },
  priceEstimate: { unitPrice: estimate },
}: LineFigures): string | null => {
  const stated =
    quantity ?? purchasedQuantity ?? paid?.per ?? estimate?.per ?? null;
  return stated && stated.unitId !== '' ? stated.unitId : null;
};
