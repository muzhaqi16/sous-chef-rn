import type { ItemType } from '#domain/items/createItemMapping';
import type { Measure } from '#domain/measure';
import type { ShownNutritionValues } from '#domain/nutrition';
import type { StorageState } from '#entities/pantryItem/domain/pantryItem';
import type { Unit } from '#entities/unit/domain/unit';
import type { PhotoCreditValue } from '#types/attribution';

/**
 * What an item's net weight measures: one package (750 mL on a bottle), one
 * serving, or a nutrition basis (100 g). Only a package figure is a pack size.
 */
export type NetWeightKind = 'PACKAGE' | 'REFERENCE' | 'SERVING';

/** The pieces a package's label states it holds ("6 x 250mL"). */
export interface PackStatement {
  readonly count: number;
  /** One piece's size; `count` × it is the package's. */
  readonly each: Measure;
  /** The container each piece comes in (a can), when the label names one. */
  readonly container: Pick<
    Unit,
    'id' | 'symbol' | 'localizedSymbolForms'
  > | null;
}

/**
 * A scan's result: the item a lookup found or the scan's new-item form created.
 * `canEdit`/`canSuggest` pick the edit action's wording (`writesItemDirectly`),
 * none if both are false; the edit sheet re-reads both from the item's snapshot.
 */
export interface ScannedItem {
  readonly id: string;
  readonly name: string;
  readonly canEdit: boolean;
  readonly canSuggest: boolean;
  /** The concepts above the product, nearest first; none for a created item. */
  readonly conceptIds: readonly string[];
  readonly description?: string;
  /** The primary photo's thumbnail, which an edit form starts from. */
  readonly imageUrl?: string;
  /**
   * The card's full-width image: the primary photo's original, else
   * `imageUrl`, with the licence credit it needs.
   */
  readonly image?: { url: string; credit?: PhotoCreditValue };
  /**
   * Per 100 g, or per the serving it names: the product's own, else its
   * concept's typical values; none when neither states any.
   */
  readonly nutrition?: ShownNutritionValues;
  /** The code that was scanned, which is what the card shows. */
  readonly upc: string;
  /**
   * The scanned barcode's product record. An add naming it stores the pack the
   * scan reported: its size, brand and barcode.
   */
  readonly variationId?: string;
  /** Where that record's facts came from, e.g. `OPENFOODFACTS`. */
  readonly source?: string;
  readonly unitId?: string;
  /** The scanned barcode's own figure, in `displayUnit`. */
  readonly netWeight?: number;
  /** What `netWeight` measures; only a PACKAGE figure is a package size. */
  readonly netWeightKind?: NetWeightKind;
  readonly displayUnit?: Pick<Unit, 'id' | 'name' | 'symbol'>;
  /** A PACKAGE `netWeight` read in each unit system; none for another kind. */
  readonly packageSize?: Measure;
  /** The package as the pieces its label states; none where packageSize is. */
  readonly packs?: PackStatement;
  /** The unit an add naming no unit counts the row in. */
  readonly trackingUnit?: Pick<Unit, 'id' | 'name' | 'symbol' | 'type'>;
  /** The container households count the product in; none below their floor. */
  readonly suggestedPackageUnit?: Pick<
    Unit,
    'id' | 'symbol' | 'localizedSymbolForms'
  >;
  /** The scanned barcode's own brand; never one picked from the item's list. */
  readonly brandName?: string;
  readonly brandId?: string;
  /** The company that brand is part of, as the catalog names it. */
  readonly brandParentName?: string;
  readonly type?: ItemType;
  readonly storageState?: StorageState;
  readonly shelfLifeDays?: number;
  readonly shelfLifeOpenedDays?: number;
  readonly tags?: readonly string[];
  readonly categories?: readonly {
    readonly id: string;
    readonly name: string;
    readonly isPrimary?: boolean;
  }[];
}
