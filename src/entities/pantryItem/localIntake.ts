import type {
  CreatePantryItemInput,
  QuantityInput,
} from '#graphql/generated/schemaTypes';
import { flexibleQuantityValue, type PackageSize } from '#domain/stockAmount';
import type { LocalPantryItem } from './writeLocalPantryItem';

/** What an add states, as the row it shows before the server answers reads it. */
export type IntakeStatement = Pick<
  CreatePantryItemInput,
  | 'item'
  | 'stockAmount'
  | 'packageSize'
  | 'storage'
  | 'purchase'
  | 'expiresOn'
  | 'measurementProfile'
>;

/** A package's size as the row holds it: only one stated by a held unit's id. */
function heldSizeOf(
  size: QuantityInput | null | undefined,
): PackageSize | null {
  const netWeight = size ? flexibleQuantityValue(size.value) : null;
  return size?.unit.id && netWeight !== null
    ? { netWeight, netWeightUnitId: size.unit.id }
    : null;
}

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
  const { portionUnit, portionsPerTrackingUnit } =
    input.measurementProfile ?? {};
  const { measured, packages } = input.stockAmount;
  const portionUnitId = portionUnit?.id;
  const { inline } = input.item;
  return {
    pantryId,
    itemName,
    itemId: input.item.id ?? inline?.id ?? null,
    quantity: measured ? flexibleQuantityValue(measured.value) : packages.count,
    unitId: measured ? measured.unit.id : packages.unit?.id,
    storageState: input.storage?.storageState,
    acquisitionMethod: input.purchase?.acquisitionMethod,
    expiresOn: input.expiresOn,
    packageSize: heldSizeOf(packages?.size ?? input.packageSize),
    brand: inline?.brandName ? { name: inline.brandName } : null,
    category: inline?.category?.name,
    portions:
      portionUnitId && portionsPerTrackingUnit
        ? { unitId: portionUnitId, perPackage: portionsPerTrackingUnit }
        : null,
    ...local,
  };
}
