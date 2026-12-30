import type {
  EntryImage,
  ImageRendition,
  ImageSource,
  ItemPhoto,
} from '#domain/image';
import type { Measure, UnitType } from '#domain/measure';
import type { Money } from '#domain/money';
import type { ShownNutritionValues } from '#domain/nutrition';
import type { Aisle } from './aisle';
import type { PurchaseStore } from './purchase';

/** A line on a list, as the list shows it. */
export interface ShoppingListLine {
  readonly id: string;
  readonly name: string;
}

/** The flow that put a line on a list, as the server names it. */
export type LineOrigin =
  | 'EXPIRING'
  | 'FROM_MEAL_PLAN'
  | 'FROM_RECIPE'
  | 'LOW_STOCK'
  | 'MANUAL'
  | 'PANTRY_MISSING'
  | 'RECURRING'
  | 'SUGGESTED';

/** The planned meal and recipe line a line was added for. */
export interface PlannedSource {
  readonly mealPlanId: string;
  readonly mealPlanItemId: string;
  readonly recipeId: string;
  readonly recipeIngredientId: string;
}

/** A line the person adds: a catalog item, else the name typed for one. */
export interface NewListLine {
  /** Minted on the device, so a replay lands on the same line. */
  readonly id: string;
  readonly name: string;
  readonly itemId?: string | null;
  readonly unitId?: string | null;
  /** The unit as typed, for a line naming none of the catalog's. */
  readonly unitLabel?: string | null;
  readonly quantity?: number | null;
  readonly quantityInput?: string | null;
  readonly categoryName?: string | null;
  readonly notes?: string | null;
  /** Where it sits among the list's lines. */
  readonly positionKey?: string | null;
  /** Its brand by name, which the server matches or makes. */
  readonly brandName?: string | null;
  /** One package's net content, in `netWeightUnitId`: both or neither. */
  readonly netWeight?: number | null;
  readonly netWeightUnitId?: string | null;
  /** 0 low, 1 medium, 2 high. */
  readonly priority?: number | null;
  /** The price of one of its unit, in the list's currency. */
  readonly estimatedPrice?: Money | null;
  readonly preferredStore?: {
    readonly id: string;
    readonly name: string;
  } | null;
  /** The aisle a shopper moved it to, over its item's. */
  readonly movedToAisle?: Aisle | null;
  readonly source?: PlannedSource;
}

/** A unit a line is counted or measured in. */
export interface LineUnit {
  readonly id: string;
  readonly name: string;
  readonly symbol: string;
  readonly type: UnitType;
}

/** Someone a line names: by the name the list shows, else their profile's. */
export interface LinePerson {
  readonly id: string;
  readonly displayName: string | null;
  readonly email?: string | null;
  readonly profile: {
    readonly id: string;
    readonly displayName: string | null;
    readonly avatar: string | null;
  } | null;
}

/** Whether a line is bought, by whom, where, and what it cost. */
export interface LinePurchase {
  readonly isPurchased: boolean;
  /** When it went into a pantry; a stocked line shows it. */
  readonly movedToPantryAt: string | null;
  readonly purchasedAt: string | null;
  readonly purchasedBy: LinePerson | null;
  readonly store: PurchaseStore | null;
  readonly purchasedPrice: Money | null;
  readonly purchasedQuantity: number | null;
}

/** Whether a line is bought and its stock has not reached the pantry. */
export const awaitsPantry = (line: {
  readonly purchaseInfo: Pick<LinePurchase, 'isPurchased' | 'movedToPantryAt'>;
}): boolean =>
  line.purchaseInfo.isPurchased && !line.purchaseInfo.movedToPantryAt;

/**
 * How much of a line was bought, in its unit: what its tick recorded, else what
 * it plans, else one. As the API reads them, an amount of zero states none.
 */
export const boughtQuantity = (
  recorded: number | null | undefined,
  planned: number | null | undefined,
): number => [recorded, planned].find(isStated) ?? 1;

const isStated = (amount: number | null | undefined): amount is number =>
  typeof amount === 'number' && amount !== 0;

/** A line as the list's tabs show it; its cell reads the rest by its id. */
export interface ListedLine {
  readonly id: string;
  readonly shoppingList: { readonly id: string };
  readonly itemName: string | null;
  readonly quantity: number | null;
  /** The amount as text: as typed, or a merged line's total in kitchen fractions. */
  readonly quantityInput: string | null;
  readonly updatedAt: string;
  readonly categoryName: string | null;
  readonly notes: string | null;
  /** The unit as typed, for a line naming none of the catalog's. */
  readonly unitLabel: string | null;
  readonly unit: LineUnit | null;
  /** Its amount's readings in both systems. */
  readonly amount: Measure | null;
  readonly positionKey: string;
  readonly storeDepartment: Aisle;
  /** The aisle the person moved it to, over the item's own. */
  readonly storeDepartmentOverride: Aisle | null;
  readonly purchaseInfo: LinePurchase;
  readonly priceEstimate: { readonly estimated: Money | null };
  /** What a store's shelf price says it costs, or a substitute's. */
  readonly suggestedPrice: {
    readonly price: Money;
    readonly substitute: boolean;
  } | null;
  /** The line's own photo, shown over its item's. */
  readonly image: { readonly url: string; readonly source: ImageSource } | null;
  readonly item: {
    readonly id: string;
    readonly imageUrl: string | null;
    readonly images: readonly ImageRendition[];
    readonly storeDepartment: Aisle;
  } | null;
}

/** A line a sheet opens on, as far as the sheet reads it before its row is held. */
export interface SheetLine {
  readonly id: string;
  readonly itemName: string | null;
  readonly quantity: number | null;
  readonly unitLabel: string | null;
  readonly unit: LineUnit | null;
  readonly item: { readonly id: string } | null;
}

/** A line as its edit form opens on it. */
export interface EditedLine {
  readonly id: string;
  readonly itemName: string | null;
  readonly quantity: number | null;
  /** The amount as text: as typed, or a merged line's total in kitchen fractions. */
  readonly quantityInput: string | null;
  /** The unit as typed, for a line naming none of the catalog's. */
  readonly unitLabel: string | null;
  readonly unitId: string | null;
  readonly notes: string | null;
  readonly categoryName: string | null;
  readonly priority: number;
  readonly estimatedPrice: Money | null;
  readonly preferredStore: {
    readonly id: string;
    readonly name: string;
  } | null;
  readonly brand: { readonly id: string; readonly name: string } | null;
  /** One package's net content, in `netWeightUnit`. */
  readonly netWeight: number | null;
  readonly netWeightUnit: Omit<LineUnit, 'type'> | null;
}

/** The catalog item a line names, as the line's detail shows it. */
export interface LineCatalogItem {
  readonly id: string;
  readonly canEdit: boolean;
  readonly canSuggest: boolean;
  readonly imageUrl: string | null;
  readonly images: readonly ImageRendition[];
  readonly photos: readonly ItemPhoto[];
  /** The unit it is counted in, for a line naming none of its own. */
  readonly displayUnit: Omit<LineUnit, 'type'> | null;
  readonly nutrition: ShownNutritionValues | null;
}

/** A line as its detail screen shows it. */
export interface LineDetail {
  readonly id: string;
  readonly itemName: string | null;
  readonly quantity: number | null;
  /** The amount as text: as typed, or a merged line's total in kitchen fractions. */
  readonly quantityInput: string | null;
  /** The unit as typed, for a line naming none of the catalog's. */
  readonly unitLabel: string | null;
  readonly categoryName: string | null;
  readonly priority: number;
  readonly notes: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly brand: { readonly id: string; readonly name: string } | null;
  /** One package's net content, in `netWeightUnit`. */
  readonly netWeight: number | null;
  readonly netWeightUnit: Omit<LineUnit, 'type'> | null;
  readonly estimatedPrice: Money | null;
  readonly preferredStore: {
    readonly id: string;
    readonly name: string;
  } | null;
  readonly purchaseInfo: LinePurchase;
  /** Its item's earlier purchases: how many, and the latest's date. */
  readonly purchaseHistory: {
    readonly wasPreviouslyPurchased: boolean;
    readonly purchaseCount: number;
    readonly lastPurchasedAt: string | null;
  };
  readonly addedBy: LinePerson | null;
  readonly lastEditedBy: LinePerson | null;
  readonly origin: LineOrigin;
  /** Added for a planned meal, which its own row says. */
  readonly fromMealPlan: boolean;
  /** The line's own image, shown over its item's. */
  readonly image: EntryImage | null;
  readonly item: LineCatalogItem | null;
}
