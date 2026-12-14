import type {
  AcquisitionMethod,
  ItemCondition,
  StorageState,
} from '#graphql/generated/schemaTypes';
import type { Money } from '#domain/money';
import type { PackageSize } from '#domain/stockAmount';

/** What a create site knows about the row it adds. */
export interface LocalPantryItem {
  pantryId: string;
  itemName: string;
  /** The catalog item; a free-text create has none and gets a stand-in. */
  itemId?: string | null;
  quantity?: number | null;
  /** The stated unit only: the API resolves an unstated one from data the device lacks. */
  unitId?: string | null;
  storageState?: StorageState | null;
  expiresOn?: string | null;
  /** A picked location, shown as the pantry holds it. */
  storageLocationId?: string | null;
  /** A free-text location's name. */
  location?: string | null;
  minQuantity?: number | null;
  restockQuantity?: number | null;
  condition?: ItemCondition | null;
  acquisitionMethod?: AcquisitionMethod | null;
  tags?: string[] | null;
  storageNotes?: string | null;
  /** A typed cost, in the currency it was typed in. */
  costPerUnit?: Money | null;
  /** What one package holds as a count: 10 cans to the case. */
  portions?: { unitId: string; perPackage: number } | null;
  packageSize?: PackageSize | null;
  /** An aggregate of acquisitions whose sizes differ; null needs server conversion. */
  remainingNetWeight?: number | null;
  brand?: { id: string; name: string } | null;
  store?: { id: string; name: string } | null;
}
