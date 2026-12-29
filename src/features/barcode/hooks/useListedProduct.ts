import { useUnitIndex, useUnits } from '#entities/unit/unitData';
import type { ScannedItem } from '#features/barcode/domain/scannedItem';
import type { ScanAmount } from '#features/barcode/types';
import {
  listedAmountOf,
  listedValuesOf,
  type ListedAs,
} from '#features/barcode/utils/listedProduct';
import { packageUnitOf } from '#features/barcode/utils/scanAmount';
import {
  needsName,
  productRefOf,
  type ListedProduct,
} from '#features/pantry/domain/scanList';
import { useHeldStacks } from '#features/pantry/hooks/useHeldStacks';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { useAskForProduct, useProductLookup } from './useProductLookup';

/** The barcode a row's product was found by; the one scanned first otherwise. */
export const codeOf = (row: ListedProduct) =>
  row.barcodes.find(({ answer }) => answer && answer !== 'unknown') ??
  row.barcodes[0];

/** A row as the person sees it: its product, what it adds, and what it joins. */
export function useListedProduct(
  row: ListedProduct,
  pantryId: string | undefined,
) {
  const known = productRefOf(row);
  const code = known ? codeOf(row) : undefined;
  const { item } = useProductLookup(
    code?.value ?? null,
    code?.format,
    { pantryId },
    'cache-first',
  );
  // Live: the pantry may finish loading, or a member add one, while open.
  const held = useHeldStacks(pantryId, known?.itemId ?? '');
  const as: ListedAs = {
    item,
    packageUnit: packageUnitOf(item, held.seedUnit, useUnits() ?? []),
    system: useReadingSystem(),
  };
  const values = listedValuesOf(row, as);
  return {
    item,
    /** What the product is called; null for one that needs a name or is waited for. */
    name: item?.name ?? row.typed?.name ?? null,
    needsName: needsName(row),
    as,
    values,
    /** The stack the pantry holds it in already, which an add joins. */
    joins: known ? held.joinedIn(values.unitId) : null,
  };
}

export type ShownProduct = ReturnType<typeof useListedProduct>;

/** What saving a row sends. */
export interface ReadyProduct {
  readonly row: ListedProduct;
  readonly item: ScannedItem | null;
  readonly name: string;
  readonly amount: ScanAmount;
}

/**
 * Reads rows as they would be saved now: null for one with no name yet, or
 * whose product or unit the device doesn't hold.
 */
export function useReadListed(
  pantryId: string | undefined,
  heldUnitOf: (itemId: string) => Parameters<typeof packageUnitOf>[1],
) {
  const ask = useAskForProduct({ pantryId });
  const units = useUnits() ?? [];
  const unitIndex = useUnitIndex();
  const system = useReadingSystem();

  const itemOf = async (row: ListedProduct): Promise<ScannedItem | null> => {
    const code = productRefOf(row) ? codeOf(row) : undefined;
    return code ? ask(code.value, code.format, 'cache-first') : null;
  };

  return async (row: ListedProduct): Promise<ReadyProduct | null> => {
    const item = await itemOf(row).catch(() => null);
    const name = item?.name ?? row.typed?.name;
    if (!name) return null;
    const packageUnit = packageUnitOf(item, item && heldUnitOf(item.id), units);
    const amount = listedAmountOf(
      row,
      { item, packageUnit, system },
      unitIndex,
    );
    return amount && { row, item, name, amount };
  };
}
