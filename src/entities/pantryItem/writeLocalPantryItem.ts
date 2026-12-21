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
  /** The stated unit; null leaves it to the API, or to a piece where the phone owns its rows. */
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
  /** A brand picked by id, or typed. */
  brand?: { id?: string | null; name: string } | null;
  /** A typed category's name: the held one of that name shows. */
  category?: string | null;
  store?: { id: string; name: string } | null;
}
