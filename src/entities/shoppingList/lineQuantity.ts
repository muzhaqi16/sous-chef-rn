import type { Measure } from '#domain/measure';
import { unitRef } from '#entities/unit/unitData';
import {
  SHOPPING_LIST_ITEM_DEFAULTS,
  type ShoppingListItemFields,
} from './listRows.generated';

export type LineQuantity = NonNullable<ShoppingListItemFields['quantity']>;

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
export const measureOf = (quantity: LineQuantity): Measure | null =>
  hasReadings(quantity)
    ? {
        value: quantity.value,
        unitId: quantity.unitId,
        metric: quantity.metric,
        imperial: quantity.imperial,
      }
    : null;

/** The unit a line's amount is in, by id; null for none, or one named only by name here. */
export const lineUnitIdOf = (quantity: LineQuantity | null): string | null =>
  quantity && quantity.unitId !== '' ? quantity.unitId : null;
