import type { PackageContents } from '#domain/stockAmount';

/**
 * Where a scan started, and so what a result does: stock a pantry item, add a
 * shopping list line, or put the product in store mode's cart. A route param,
 * so a string not a callback; it names the features barcode serves, so it lives
 * here, not in the shared navigation types.
 */
export type BarcodeSource = 'pantry' | 'shoppingList' | 'storeMode';

/**
 * What a pantry add from a scan records: whole packages counted in a COUNT unit
 * (`contents` only when the user gave them; else the record's size), or a
 * measured amount.
 */
export type ScanAmount =
  | {
      packaged: true;
      count: number;
      unitId: string;
      contents: PackageContents | null;
    }
  | { packaged: false; quantity: number; unitId: string };
