import type { ExpiryKind } from '#domain/expiry';
import type { ImageSource, ItemPhoto } from '#domain/image';
import type { Measure } from '#domain/measure';
import type { Money } from '#domain/money';
import type { ShownNutritionValues } from '#domain/nutrition';
import type { Unit } from '#entities/unit/domain/unit';
import type { AcquisitionMethod, PantryItem } from './pantryItem';

/** A unit as a label names it. */
export type UnitName = Pick<
  Unit,
  'id' | 'name' | 'symbol' | 'localizedSymbolForms'
>;

/** A stack's packages: how many, of what, and how much each holds. */
export interface PackageBreakdown {
  readonly count: number;
  readonly contentUnit: UnitName;
  readonly perUnitNetWeight: number | null;
  readonly perUnitNetWeightUnit: UnitName | null;
  readonly totalNetWeight: number | null;
  /** `perUnitNetWeight` read in both unit systems. */
  readonly perUnit: Measure | null;
  /** `totalNetWeight` read in both unit systems. */
  readonly total: Measure | null;
}

/** A stack's first acquisition; a restock's is on its own batch. */
export interface StackPurchase {
  readonly purchaseDate: string;
  readonly totalPrice: Money | null;
}

/** The household's own photo of a stack, or the item photo it picked. */
export interface EntryImage {
  readonly url: string;
  readonly source: ImageSource;
  /** The item photo it picked, when it picked one. */
  readonly catalogImageId: string | null;
}

/** The catalog item a stack is of, as its detail shows it. */
export interface StackCatalogItem {
  readonly id: string;
  readonly canEdit: boolean;
  readonly canSuggest: boolean;
  readonly imageUrl: string | null;
  readonly photos: readonly ItemPhoto[];
  /** Its primary category's name, when it has one. */
  readonly categoryName: string | null;
  readonly shelfLifeDays: number | null;
  readonly shelfLifeOpenedDays: number | null;
  readonly nutrition: ShownNutritionValues | null;
}

/** A stack as its detail screen shows it. */
export interface PantryItemDetail extends PantryItem {
  readonly acquisitionMethod: AcquisitionMethod;
  readonly costPerUnit: Money | null;
  readonly totalCost: Money | null;
  readonly purchase: StackPurchase | null;
  readonly storeName: string | null;
  readonly earliestBatchExpiresOn: string | null;
  /** How far a "still good" answer moves its date, in days, and as what. */
  readonly stillGoodStepDays: number | null;
  readonly stillGoodKind: ExpiryKind | null;
  readonly packageSize: Measure | null;
  readonly packageBreakdown: PackageBreakdown | null;
  readonly entryImage: EntryImage | null;
  readonly catalogItem: StackCatalogItem;
}
