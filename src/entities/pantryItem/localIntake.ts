import type { CreatePantryItemInput } from '#graphql/generated/schemaTypes';
import { localQuantity } from '#domain/stockAmount';
import type { LocalPantryItem } from './writeLocalPantryItem';

/** What an add states, as the row it shows before the server answers reads it. */
export type IntakeStatement = Pick<
  CreatePantryItemInput,
  'item' | 'amount' | 'storage' | 'purchase' | 'measurementProfile'
>;

/**
 * The row an add shows before the server answers. An item typed inline is
 * named by its client-minted id, which the server creates it under or keeps as
 * the matched item's alias.
 */
export function localIntakeRow(
  pantryId: string,
  itemName: string,
  input: IntakeStatement,
  local?: Omit<LocalPantryItem, 'pantryId' | 'itemName'>,
): LocalPantryItem {
  const { portionUnitId, portionsPerTrackingUnit } =
    input.measurementProfile ?? {};
  const { measured, packages } = input.amount;
  return {
    pantryId,
    itemName,
    itemId: input.item.id ?? input.item.inline?.id ?? null,
    quantity: localQuantity(input.amount),
    unitId: measured?.unit?.id ?? measured?.unitId ?? packages?.unitId,
    storageState: input.storage?.storageState,
    acquisitionMethod: input.purchase?.acquisitionMethod,
    packageSize: packages?.size,
    portions:
      portionUnitId && portionsPerTrackingUnit
        ? { unitId: portionUnitId, perPackage: portionsPerTrackingUnit }
        : null,
    ...local,
  };
}
