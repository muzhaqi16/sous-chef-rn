/**
 * Pantries, their items and batches in the app's terms. A test states only
 * what it turns on. A stack is one piece unless it says otherwise, reads its
 * amount as it stores it, and is stocked, undated, unphotographed, kept in no
 * named location and offered in no ranked unit; a batch starts active, sealed,
 * unpriced, undated and bought nowhere in particular. Every other field is
 * the server's, completed from the SDL.
 */
import type { DeepPartial } from '@apollo/client/utilities';
import type { Unmasked } from '@apollo/client/masking';
import type { StorageType } from '#entities/storageLocation/domain/storageLocation';
import type { UnitType } from '#domain/measure';
import type { Money } from '#domain/money';
import type { ExpiryKind } from '#domain/expiry';
import type { ImageSet } from '#domain/image';
import type {
  BatchStatus,
  ItemCondition,
  StorageState,
} from '#entities/pantryItem/domain/pantryItem';
import { PANTRY_ITEM_DEFAULTS } from '#entities/pantryItem/pantryRows.generated';
import type { Unit } from '#entities/unit/domain/unit';
import type { BulkCreatePantryItemsMutation } from '#features/pantry/graphql/pantry.generated';
import type { ErrorCode } from '#graphql/generated/schemaTypes';
import { useStore } from '#store';
import { isRecord } from '#utils/isRecord';
import { landListSeed } from '../scopeRowSeed';
import { landPantry } from '../fixtures/pantryFixtures';
import { statedMoney } from '../fixtures/money';
import { type ItemNames, displayNames } from './itemNames';
import type { Seed } from './seed';

/** A unit as a test names it (its id is `unit-<symbol>`); a count unless said. */
export interface UnitSeed {
  symbol: string;
  type?: UnitType;
  isDisplayedAsFraction?: boolean;
}

/** A count multiple of another unit: a dozen is twelve pieces. */
export interface CountedUnitSeed extends UnitSeed {
  of: string;
  factor: number;
  fractions?: readonly number[];
}

/** A unit the server ranks for an action on a stack. */
export interface RankedUnitSeed extends UnitSeed {
  /** Its place in the server's ranking; its place in the list unless said. */
  rank?: number;
  /** The step an amount in it moves by; 1 unless said. */
  increment?: number;
  /** A count multiple of another unit, by its symbol: a dozen of pieces. */
  of?: string;
  factor?: number;
  fractions?: readonly number[];
}

/** A measure only an estimate relates to a stack. */
export interface EstimatedUnitSeed extends UnitSeed {
  /** About how much of the stack one of it takes, in the stack's own unit. */
  takes: number;
}

/** A figure in one unit, by the unit's symbol. */
export interface FigureSeed {
  value: number;
  unit: string;
}

/** A stored figure, and how each system reads it where that differs. */
export interface MeasureSeed extends FigureSeed {
  type?: UnitType;
  metric?: FigureSeed;
  imperial?: FigureSeed;
}

export interface PantryItemBatchSeed {
  id: string;
  batchNumber?: number;
  quantity?: number;
  status?: BatchStatus;
  isOpened?: boolean;
  /** The day it was opened; nobody said unless said. */
  openedAt?: string | null;
  expiresOn?: string | null;
  expiryKind?: ExpiryKind | null;
  /** The date a move to the freezer sets; none unless said. */
  ifFrozenExpiresOn?: string | null;
  ifFrozenExpiryKind?: ExpiryKind | null;
  willLoseDateIfFrozen?: boolean;
  /** What a move out of the freezer sets, counted from that day. */
  ifThawedDaysLeft?: number | null;
  ifThawedExpiryKind?: ExpiryKind | null;
  willLoseDateIfThawed?: boolean;
  /** Frozen when its date had already passed. */
  wasPastDateWhenFrozen?: boolean;
  isExpiryManual?: boolean;
  netWeight?: number | null;
  packageSize?: MeasureSeed | null;
  remaining?: MeasureSeed | null;
  remainingNetWeight?: number | null;
  storeName?: string | null;
  costPerUnit?: Money | null;
  /** What was paid for its purchase, and what is left of it is worth: alike unless both are said. */
  totalPrice?: Money | null;
  totalCost?: Money | null;
  purchasedOn?: string | null;
  createdAt?: string;
  depletedAt?: string | null;
  notes?: string | null;
  /** What one of it divides into; undivided unless said. */
  portionsPerTrackingUnit?: number | null;
}

export interface PantryItemSeed {
  id: string;
  /** The server's version, which a write sends as its lock; 1 unless said. */
  version?: number;
  /** The catalog item it is a stack of; `item-<its id>` unless said. */
  item?: { id: string };
  /** The food it is, by id, as the server says; its own item unless said. */
  foodId?: string;
  /** The foods it is a kind of, by id: whole milk is milk. */
  broaderFoodIds?: readonly string[];
  /** The foods a cook makes from it, by id: lemon juice from lemons. */
  madeFoodIds?: readonly string[];
  name?: string;
  /** The catalog's name for it, where the household typed its own. */
  catalogName?: string;
  quantity?: number;
  unit?: UnitSeed;
  displayUnit?: CountedUnitSeed;
  netWeightUnit?: UnitSeed;
  /** The count unit one portion is, by its symbol. */
  portionUnit?: string | null;
  portionsPerTrackingUnit?: number | null;
  /** It is only counted whole, by its portion unit where it has one: eggs. */
  isWholePortionsOnly?: boolean;
  remainingPortions?: number | null;
  /** What one package holds, in its net weight unit. */
  netWeight?: number | null;
  /** What one package holds, as the server states it. */
  packageSize?: MeasureSeed | null;
  /** The unopened packages among what it holds; all of them unless said. */
  fullPackages?: number;
  /** The unit its last use was stated in, by its symbol. */
  consumeUnit?: string | null;
  /** The units a use of it is offered in, most likely first. */
  useUnits?: readonly RankedUnitSeed[];
  /** The kitchen measures only an estimate reaches, smallest first. */
  estimatedUnits?: readonly EstimatedUnitSeed[];
  /** The units a restock of it is offered in, most likely first. */
  restockUnits?: readonly RankedUnitSeed[];
  /**
   * Added on this device and not yet answered: its unit is the neutral one a
   * local create holds until the server names it.
   */
  madeHere?: boolean;
  /** The amount the stack shows; the stored amount unless said. */
  displayAmount?: FigureSeed;
  /** What is left as the server reads it; the stored amount unless said. */
  amountLeft?: MeasureSeed;
  remaining?: MeasureSeed | null;
  remainingNetWeight?: number | null;
  lastUsedAt?: string | null;
  /** When it was added; the server's default unless said. */
  createdAt?: string;
  /** When it last changed; the server's default unless said. */
  updatedAt?: string;
  /** What it holds now; its quantity unless said. */
  heldQuantity?: number;
  expiresOn?: string | null;
  expiryKind?: ExpiryKind | null;
  /** The date a move to the freezer sets; none unless said. */
  ifFrozenExpiresOn?: string | null;
  ifFrozenExpiryKind?: ExpiryKind | null;
  willLoseDateIfFrozen?: boolean;
  /** What a move out of the freezer sets, counted from that day. */
  ifThawedDaysLeft?: number | null;
  ifThawedExpiryKind?: ExpiryKind | null;
  willLoseDateIfThawed?: boolean;
  /** Frozen when its date had already passed. */
  wasPastDateWhenFrozen?: boolean;
  /** How far Still good moves a passed date, and the kind of date it makes. */
  stillGoodStepDays?: number | null;
  /** The most days a Still good may give; unstated, the API's own ceiling. */
  stillGoodMaxDays?: number;
  /** How long the catalog says it keeps unopened, and once opened. */
  shelfLifeDays?: number | null;
  shelfLifeOpenedDays?: number | null;
  stillGoodKind?: ExpiryKind | null;
  image?: Partial<ImageSet>;
  /** The catalog photo its own image is, by id; none (its own upload) unless said. */
  entryPhotoId?: string | null;
  /** The catalog item's approved photos, by id, each at `https://cdn.test/<id>.jpg`. */
  photos?: readonly string[];
  /** The catalog item's category, by name. */
  category?: string | null;
  /** Whether the person may suggest a change to the catalog item. */
  canSuggest?: boolean;
  /** The nutrition shown for it: its own, or a concept's typical values. */
  nutrition?: NutritionSeed | null;
  /** What its stock left is worth, by unit and in all, as the server values it. */
  costPerUnit?: Money | null;
  totalCost?: Money | null;
  /** The soonest date among its active batches. */
  earliestBatchExpiresOn?: string | null;
  /** The name of the location it is kept in. */
  storageLocation?: string | null;
  /** What kind of place that is; a pantry shelf unless said. */
  storageLocationType?: StorageType;
  /** The name of the store it was bought at. */
  storeName?: string | null;
  /** The name of its brand. */
  brand?: string | null;
  storageState?: StorageState;
  /** How its catalog item is normally kept; on a shelf unless said. */
  itemStorageState?: StorageState;
  condition?: ItemCondition;
  storageNotes?: string | null;
  tags?: readonly string[];
  minQuantity?: number | null;
  restockQuantity?: number | null;
  batches?: readonly PantryItemBatchSeed[];
}

/** Nutrition per serving: calories alone, the rest unknown. */
export interface NutritionSeed {
  calories: number;
  /** The concept whose typical values these are, by name. */
  typicalOf?: string;
  /** That concept's names in other languages. */
  typicalNames?: ItemNames;
}

export interface PantrySeed {
  id: string;
  /** The server's version, which a save sends as its lock; 1 unless said. */
  version?: number;
  name?: string;
  description?: string | null;
  homeId?: string;
  /** Its home's default pantry, the one shown when none is chosen. */
  isDefault?: boolean;
  /** The places its home keeps food in, at no set temperature unless said. */
  locations?: readonly {
    id: string;
    name: string;
    temperature?: StorageState;
    /** A pantry shelf unless said. */
    type?: StorageType;
  }[];
  items?: readonly PantryItemSeed[];
  /** The pantry the app has selected; the selection goes after the test. */
  selected?: boolean;
}

export const aPantryItemBatch = (
  batch: PantryItemBatchSeed,
): PantryItemBatchSeed => batch;

export const aPantryItem = (item: PantryItemSeed): PantryItemSeed => item;

const PIECE: UnitSeed = { symbol: 'pc' };

const unitId = (symbol: string) => `unit-${symbol}`;

/** A unit as the device holds it, named by its symbol; no container. */
export const aUnit = ({
  symbol,
  type = 'COUNT',
  isDisplayedAsFraction = false,
}: UnitSeed): Unit & { isContainer: boolean; step: number } => ({
  id: unitId(symbol),
  name: symbol,
  symbol,
  type,
  isDisplayedAsFraction,
  isContainer: false,
  step: 1,
});

const unitRow = ({
  symbol,
  type = 'COUNT',
  isDisplayedAsFraction = false,
}: UnitSeed) => ({
  __typename: 'Unit',
  id: unitId(symbol),
  name: symbol,
  symbol,
  type,
  isDisplayedAsFraction,
  commonFractions: null,
});

const countedUnitRow = ({
  of,
  factor,
  fractions,
  ...unit
}: CountedUnitSeed) => ({
  ...unitRow(unit),
  hasStandardCountFactor: true,
  baseUnitId: unitId(of),
  conversionFactor: factor,
  commonFractions: fractions ?? null,
});

// A reading names its unit by id; the device holds the rest.
const readingRow = ({ value, unit }: FigureSeed) => ({
  __typename: 'QuantityReading',
  value,
  unitId: unitId(unit),
});

const measureRow = ({ metric, imperial, ...stored }: MeasureSeed) => ({
  __typename: 'Quantity',
  value: stored.value,
  unitId: unitId(stored.unit),
  metric: readingRow(metric ?? stored),
  imperial: readingRow(imperial ?? stored),
});

/** One package's contents: the seed's measure, else its net weight in its unit. */
const packageSizeRow = (
  size: MeasureSeed | null | undefined,
  netWeight: number | null | undefined,
  netWeightUnit: UnitSeed | undefined,
) => {
  const stated =
    size ??
    (netWeight != null && netWeightUnit
      ? {
          value: netWeight,
          unit: netWeightUnit.symbol,
          type: netWeightUnit.type,
        }
      : null);
  return stated
    ? {
        ...measureRow(stated),
        unit: unitRow(
          netWeightUnit?.symbol === stated.unit
            ? netWeightUnit
            : { symbol: stated.unit, type: stated.type },
        ),
      }
    : null;
};

/** What is left of the contents: the seed's measure, else its figure in `unit`. */
const remainingRow = (
  remaining: MeasureSeed | null | undefined,
  remainingNetWeight: number | null | undefined,
  unit: string | undefined,
) => {
  if (remaining) return measureRow(remaining);
  return remainingNetWeight != null && unit
    ? measureRow({ value: remainingNetWeight, unit })
    : null;
};

/** `value` in the unit `symbol` names, as the server states a figure. */
const figureRow = (value: number, symbol: string) => ({
  __typename: 'Quantity',
  value,
  unitId: unitId(symbol),
});

const figureOrNull = (value: number | null | undefined, symbol: string) =>
  value === null || value === undefined ? value : figureRow(value, symbol);

/** `money` for one of the unit `symbol` names, as the server states a price. */
const unitPriceRow = (money: Money | null | undefined, symbol: string) =>
  money
    ? {
        __typename: 'UnitPrice',
        money: statedMoney(money),
        per: figureRow(1, symbol),
      }
    : null;

const rankedRow = (
  { rank, increment = 1, of, factor, fractions, ...unit }: RankedUnitSeed,
  index: number,
) => ({
  __typename: 'RankedUnit',
  rank: rank ?? index,
  defaultIncrement: figureRow(increment, unit.symbol),
  commonFractions: fractions ?? null,
  isWholeContainer: false,
  unit: {
    ...unitRow(unit),
    hasStandardCountFactor: of !== undefined,
    baseUnitId: of === undefined ? null : unitId(of),
    conversionFactor: factor ?? 1,
    commonFractions: fractions ?? null,
  },
});

/** The catalog item it is a stack of, and the entry's own image. */
const shownNutrition = (
  itemId: string,
  { calories, typicalOf, typicalNames }: NutritionSeed,
) => ({
  __typename: 'ShownNutrition',
  facts: {
    __typename: 'NutritionFacts',
    id: `facts-${itemId}`,
    calories,
    totalFat: null,
    saturatedFat: null,
    transFat: null,
    cholesterol: null,
    sodium: null,
    totalCarbs: null,
    dietaryFiber: null,
    totalSugars: null,
    addedSugars: null,
    protein: null,
    vitaminD: null,
    calcium: null,
    iron: null,
    potassium: null,
    servingSize: null,
    servingUnitText: null,
  },
  typicalOf: typicalOf
    ? {
        __typename: 'Item',
        id: `item-${typicalOf}`,
        name: typicalOf,
        displayNames: displayNames(typicalNames),
        version: 1,
      }
    : null,
});

/** The catalog item's own facts, where the test says. */
const catalogFields = (
  itemId: string,
  { photos, category, canSuggest, nutrition }: PantryItemSeed,
) => ({
  ...(photos && {
    photos: photos.map(photoId => ({
      __typename: 'ItemPhoto',
      id: photoId,
      url: `https://cdn.test/${photoId}.jpg`,
      perspective: null,
      isPrimary: false,
      status: 'APPROVED',
      credit: null,
      variants: [],
    })),
  }),
  ...(category !== undefined && {
    categories: category
      ? [
          {
            __typename: 'ItemCategory',
            id: `item-category-${itemId}`,
            isPrimary: true,
            category: {
              __typename: 'Category',
              id: `category-${category}`,
              name: category,
              version: 1,
            },
          },
        ]
      : [],
  }),
  ...(canSuggest !== undefined && { canSuggest }),
  ...(nutrition !== undefined && {
    shownNutrition: nutrition && shownNutrition(itemId, nutrition),
  }),
});

const itemFields = (stack: PantryItemSeed) => {
  const { id, item, image = {}, entryPhotoId = null } = stack;
  const { entryImage, renditions = [], originalUrl = null } = image;
  const itemId = item?.id ?? `item-${id}`;
  const { foodId = itemId, broaderFoodIds = [], madeFoodIds = [] } = stack;
  return {
    itemId,
    image: entryImage
      ? {
          __typename: 'EntryImage',
          catalogImageId: entryPhotoId,
          ...entryImage,
        }
      : null,
    item: {
      __typename: 'Item',
      id: itemId,
      version: 1,
      name: stack.catalogName ?? stack.name ?? `Item ${id}`,
      rootId: foodId,
      ancestors: broaderFoodIds.map(broaderId => ({
        __typename: 'Item',
        id: broaderId,
        version: 1,
      })),
      coveredRootIds: [foodId, ...broaderFoodIds, ...madeFoodIds],
      imageUrl: originalUrl,
      images: renditions.map((rendition, index) => ({
        __typename: 'ItemImage',
        id: `image-${id}-${index}`,
        ...rendition,
      })),
      shelfLifeDays: stack.shelfLifeDays ?? null,
      shelfLifeOpenedDays: stack.shelfLifeOpenedDays ?? null,
      storageState: stack.itemStorageState ?? 'AMBIENT',
      ...catalogFields(itemId, stack),
    },
  };
};

/** How it is kept and labelled, where the test says. */
const keptFields = ({
  brand,
  storageState,
  condition,
  storageNotes,
  tags,
  minQuantity,
  restockQuantity,
  costPerUnit,
  totalCost,
  earliestBatchExpiresOn,
  unit = PIECE,
}: PantryItemSeed) => ({
  ...(brand !== undefined && {
    brand: brand && {
      __typename: 'Brand',
      id: `brand-${brand}`,
      name: brand,
    },
  }),
  ...(storageState && { storageState }),
  ...(condition && { condition }),
  ...(storageNotes !== undefined && { storageNotes }),
  ...(tags && { tags: [...tags] }),
  ...(minQuantity !== undefined && {
    minQuantity: figureOrNull(minQuantity, unit.symbol),
  }),
  ...(restockQuantity !== undefined && {
    restockQuantity: figureOrNull(restockQuantity, unit.symbol),
  }),
  ...(costPerUnit !== undefined && {
    unitCost: unitPriceRow(costPerUnit, unit.symbol),
  }),
  ...(totalCost !== undefined && { totalCost: statedMoney(totalCost) }),
  ...(earliestBatchExpiresOn !== undefined && { earliestBatchExpiresOn }),
});

const storeRow = (name: string | null | undefined) =>
  name ? { __typename: 'Store', id: `store-${name}`, name } : null;

/** The stack's own columns beyond what the pantry fixture states. */
const stackFields = (item: PantryItemSeed) => {
  const unit = item.unit ?? PIECE;
  const quantity = item.quantity ?? 1;
  const shown = item.displayAmount ?? { value: quantity, unit: unit.symbol };
  return {
    version: item.version ?? 1,
    displayAmount: {
      __typename: 'DisplayAmount',
      value: shown.value,
      fraction: null,
      unit: { __typename: 'Unit', id: unitId(shown.unit), symbol: shown.unit },
    },
    amountLeft: measureRow(
      item.amountLeft ?? { value: quantity, unit: unit.symbol },
    ),
    remaining: remainingRow(
      item.remaining,
      item.remainingNetWeight,
      item.packageSize?.unit ?? item.netWeightUnit?.symbol,
    ),
    lastUsedAt: item.lastUsedAt ?? null,
    ...(item.createdAt === undefined ? {} : { createdAt: item.createdAt }),
    ...(item.updatedAt === undefined ? {} : { updatedAt: item.updatedAt }),
    portionUnitId: item.portionUnit ? unitId(item.portionUnit) : null,
    portionUnit: item.portionUnit
      ? unitRow({ symbol: item.portionUnit })
      : null,
    portionsPerTrackingUnit: item.portionsPerTrackingUnit ?? null,
    isWholePortionsOnly: item.isWholePortionsOnly ?? false,
    remainingPortions:
      figureOrNull(item.remainingPortions, item.portionUnit ?? unit.symbol) ??
      null,
    packageSize: packageSizeRow(
      item.packageSize,
      item.netWeight,
      item.netWeightUnit,
    ),
    stockBreakdown: {
      __typename: 'StockBreakdown',
      fullPackages: item.fullPackages ?? item.heldQuantity ?? quantity,
    },
    activeBatchCount: (item.batches ?? []).filter(
      batch => (batch.status ?? 'ACTIVE') === 'ACTIVE',
    ).length,
    consumeUnit: item.consumeUnit
      ? unitRow({ symbol: item.consumeUnit })
      : null,
    consumptionUnits: (item.useUnits ?? []).map(rankedRow),
    estimatedConsumptionUnits: (item.estimatedUnits ?? []).map(
      ({ takes, ...measure }) => ({
        __typename: 'EstimatedUnit',
        unit: unitRow(measure),
        amountPerUnit: figureRow(takes, unit.symbol),
      }),
    ),
    restockUnits: (item.restockUnits ?? []).map(rankedRow),
    isLowStock: false,
    expiresOn: item.expiresOn ?? null,
    expiryKind: item.expiryKind ?? null,
    ifFrozenExpiresOn: item.ifFrozenExpiresOn ?? null,
    ifFrozenExpiryKind: item.ifFrozenExpiryKind ?? null,
    willLoseDateIfFrozen: item.willLoseDateIfFrozen ?? false,
    ifThawedDaysLeft: item.ifThawedDaysLeft ?? null,
    ifThawedExpiryKind: item.ifThawedExpiryKind ?? null,
    willLoseDateIfThawed: item.willLoseDateIfThawed ?? false,
    wasPastDateWhenFrozen: item.wasPastDateWhenFrozen ?? false,
    stillGoodStepDays: item.stillGoodStepDays ?? null,
    stillGoodMaxDays: item.stillGoodMaxDays ?? 365,
    stillGoodKind: item.stillGoodKind ?? null,
    ...itemFields(item),
    ...(item.storeName !== undefined && { store: storeRow(item.storeName) }),
    storageLocation: item.storageLocation
      ? {
          __typename: 'StorageLocation',
          id: `location-${item.storageLocation}`,
          name: item.storageLocation,
          type: item.storageLocationType ?? 'PANTRY_SHELF',
        }
      : null,
    ...keptFields(item),
  };
};

const batchRow = (
  pantryItemId: string,
  {
    storeName,
    purchasedOn,
    quantity,
    isExpiryManual = false,
    netWeight,
    packageSize,
    remaining,
    remainingNetWeight,
    costPerUnit,
    totalCost,
    totalPrice,
    ...batch
  }: PantryItemBatchSeed,
  netWeightUnit: UnitSeed | undefined,
  trackingUnit: UnitSeed,
) => ({
  __typename: 'PantryItemBatch',
  pantryItemId,
  status: 'ACTIVE',
  isOpened: false,
  openedAt: null,
  expiresOn: null,
  expiryKind: null,
  ifFrozenExpiresOn: null,
  ifFrozenExpiryKind: null,
  willLoseDateIfFrozen: false,
  ifThawedDaysLeft: null,
  ifThawedExpiryKind: null,
  willLoseDateIfThawed: false,
  wasPastDateWhenFrozen: false,
  portionsPerTrackingUnit: null,
  depletedAt: null,
  notes: null,
  ...batch,
  ...(quantity !== undefined && {
    quantity: { __typename: 'Quantity', value: quantity },
  }),
  isExpiryManual: isExpiryManual,
  unitPrice: unitPriceRow(costPerUnit, trackingUnit.symbol),
  totalPrice: statedMoney(totalPrice ?? totalCost),
  totalCost: statedMoney(totalCost ?? totalPrice),
  packageSize: packageSizeRow(packageSize, netWeight, netWeightUnit),
  remaining: remainingRow(
    remaining,
    remainingNetWeight,
    packageSize?.unit ?? netWeightUnit?.symbol,
  ),
  store: storeRow(storeName),
  purchase: purchasedOn
    ? {
        __typename: 'Purchase',
        id: `purchase-${batch.id}`,
        purchasedAt: purchasedOn,
      }
    : null,
});

/** A pantry the device holds whole, with its items and their batches. */
export const aPantry = ({
  id,
  version,
  name,
  description,
  homeId,
  isDefault,
  locations = [],
  items = [],
  selected = false,
}: PantrySeed): Seed => ({
  land() {
    if (selected) {
      useStore.setState({ selectedPantryId: id });
    }
    landPantry({
      id,
      version,
      name,
      description,
      homeId,
      isDefault,
      storageLocations: [...locations],
      items: items.map(item => ({
        id: item.id,
        itemName: item.name,
        quantity: item.quantity,
        heldQuantity: item.heldQuantity,
        unit: item.madeHere
          ? PANTRY_ITEM_DEFAULTS.fields.trackingUnit
          : unitRow(item.unit ?? PIECE),
        displayUnit: item.displayUnit && countedUnitRow(item.displayUnit),
        fields: stackFields(item),
      })),
    });
    landListSeed(
      items.flatMap(item =>
        (item.batches ?? []).map(batch =>
          batchRow(item.id, batch, item.netWeightUnit, item.unit ?? PIECE),
        ),
      ),
    );
  },
});

/** Why the API refuses a stack: its code, and the input it refuses it on. */
export interface AddRefusal {
  readonly code: ErrorCode;
  readonly path?: string;
}

/**
 * The API's answer to several stacks added at once: each lands as sent, but
 * those `refusalOf` refuses.
 */
export const addsAnswered = (
  input: unknown,
  refusalOf: (item: Record<string, unknown>) => AddRefusal | null = () => null,
): DeepPartial<Unmasked<BulkCreatePantryItemsMutation>> => ({
  bulkCreatePantryItems: {
    __typename: 'BulkCreatePantryItemsPayload',
    results: addsIn(input).map((item, index) => {
      const refusal = refusalOf(item);
      return {
        index,
        didSucceed: !refusal,
        failure: refusal && {
          code: refusal.code,
          disposition: 'FAIL',
          issues: refusal.path
            ? [{ path: `items[${index}].${refusal.path}` }]
            : [],
        },
        pantryItem: refusal
          ? null
          : {
              id: String(item.id),
              version: 1,
              pantryId: String(item.pantryId),
              itemId:
                isRecord(item.item) && typeof item.item.id === 'string'
                  ? item.item.id
                  : undefined,
            },
      };
    }),
  },
});

/** The stacks a request adds, in the order sent. */
export const addsIn = (input: unknown): Record<string, unknown>[] =>
  isRecord(input) && Array.isArray(input.items)
    ? input.items.filter(isRecord)
    : [];
