import { and, asc, desc, eq, inArray, isNotNull, type SQL } from 'drizzle-orm';
import {
  useLocalWrite,
  type WriteSettle,
} from '#apollo/pendingWrites/useLocalWrite';
import { UnreadVersionError } from '#apollo/utils/entityWriteChain';
import { settleMutation } from '#apollo/utils/settleMutation';
import type { Amount, Measure, ReadingSystem, UnitType } from '#domain/measure';
import { toShownNutrition } from '#domain/nutrition';
import { foodNameKey, sameFood } from '#domain/sameFood';
import { BatchStatus, SyncScopeKind } from '#graphql/generated/schemaTypes';
import { useTranslation } from '#i18n';
import { heldReplica } from '#replica/heldReplica';
import { holdsScope, reachOf } from '#replica/localReplica';
import { mapRows, NO_MAPPED_ROWS, type MappedRows } from '#replica/mapRows';
import { rowDb } from '#replica/rowDb';
import { REACH_TABLE, type RowStore } from '#replica/rowStore';
import { absentFieldsOf } from '#replica/rowTables';
import { serverStateOf } from '#replica/serverState';
import { useTableRead } from '#replica/useLiveRows';
import { heldRow, useRow } from '#replica/useRow';
import { useServerChange } from '#replica/useServerChange';
import {
  type CategoryIndex,
  categoryIndexIn,
  useCategoryIndex,
} from '#entities/category/categoryData';
import {
  measureIn,
  type UnitIndex,
  unitIndexIn,
  unitOfAmount,
  unitOfRow,
  useUnitIndex,
} from '#entities/unit/unitData';
import type { CountedUnit } from '#entities/unit/domain/unit';
import { unitChoices } from '#entities/unit/domain/unitChoices';
import { heldEntry } from '#utils/heldEntry';
import { usePreservedValue } from '#hooks/utils/usePreservedValue';
import { dedupeById } from '#utils/dedupeById';
import type { HeldItem } from '#domain/items/itemSuggestion';
import { CATEGORY_TABLE } from '#entities/category/categoryRows.generated';
import { UNIT_TABLE } from '#entities/unit/unitRows.generated';
import { moneyOf } from '#entities/currency/moneyData';
import type {
  PantryItem,
  PantryItemBatch,
  EstimatedUnit,
  RankedUnit,
  StackStorage,
  StackUnits,
} from './domain/pantryItem';
import type {
  PackageBreakdown,
  PantryItemDetail,
} from './domain/pantryItemDetail';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
  PANTRY_TABLE,
  pantryItemBatchRows,
  pantryItemRows,
  type PantryItemBatchRow,
  type PantryItemRow,
} from './pantryRows.generated';
import { answeredStackId } from './answeredStack';
import { openPantryItemBatchWrite } from './pantryItemWrites';
import type { FoodMatching } from './domain/foodStacks';
import { foodsOutIn, stockDaysOf, type StockDays } from './domain/outOfStock';
import { stackAmountIn } from './domain/stackAmount';
import { writtenNote } from './domain/stockCount';
import { isLowOnStock } from './domain/stockDisplay';
import { inTrackingUnit } from './stock';
import { stackMeasureOf } from './stackMeasure';
import { storageOf } from './stockRows';
import { todayKey } from '#utils/dateUtils';
import { generateEntityId } from '#utils/generateEntityId';

const measureOrNull = (
  quantity: PantryItemRow['amountLeft'] | null,
  units: UnitIndex,
): Measure | null => quantity && measureIn(units, quantity);

const wholeOnlyUnitIdOf = ({
  isWholePortionsOnly,
  portionUnitId,
  portionsPerTrackingUnit,
  trackingUnit,
}: PantryItemRow): string | null => {
  if (!isWholePortionsOnly) return null;
  return portionUnitId && portionsPerTrackingUnit
    ? portionUnitId
    : trackingUnit.id;
};

/**
 * A stack as the app reads it. Its amount is the server's reading, so it shows
 * before the device holds its unit, which is null until then.
 */
const toPantryItem = (row: PantryItemRow, units: UnitIndex): PantryItem => ({
  id: row.id,
  pantryId: row.pantryId,
  itemId: row.itemId,
  foodId: row.item.rootId || row.item.id,
  broaderFoodIds: row.item.ancestors.map(({ id }) => id),
  coveredFoodIds: row.item.coveredRootIds,
  name: row.itemName,
  quantity: row.quantity.value,
  unitId: row.trackingUnit.id,
  unit: unitOfRow(units, row.trackingUnit),
  displayUnit: heldEntry(units, row.displayUnit),
  netWeightUnit: heldEntry(units, row.packageSize?.unit),
  portionUnitId: row.portionUnitId,
  amountLeft: measureIn(units, row.amountLeft),
  displayAmount: {
    quantity: row.displayAmount.value,
    unitId: row.displayAmount.unit.id,
  },
  remaining: measureOrNull(row.remaining, units),
  remainingNetWeight: row.remaining?.value ?? null,
  lastUsedAt: row.lastUsedAt,
  image: {
    entryImage: row.image
      ? { url: row.image.url, source: row.image.source }
      : null,
    renditions: row.item.images.map(({ kind, url }) => ({ kind, url })),
    originalUrl: row.item.imageUrl,
  },
  heldQuantity: row.heldQuantity.value,
  isLowStock: isLowOnStock({
    heldQuantity: row.heldQuantity.value,
    minQuantity: row.minQuantity?.value ?? null,
  }),
  expiresOn: row.expiresOn,
  expiryKind: row.expiryKind,
  ifFrozenExpiresOn: row.ifFrozenExpiresOn,
  ifFrozenExpiryKind: row.ifFrozenExpiryKind,
  wasPastDateWhenFrozen: row.wasPastDateWhenFrozen,
  stillGoodStepDays: row.stillGoodStepDays,
  stillGoodKind: row.stillGoodKind,
  storageLocationId: row.storageLocation?.id ?? null,
  storageLocationName: row.storageLocation?.name ?? null,
  ...storageOf(row),
  shelfLifeDays: row.item.shelfLifeDays,
  fullPackages: row.stockBreakdown.fullPackages,
  activeBatchCount: row.activeBatchCount,
  netWeight: row.packageSize?.value ?? null,
  consumeUnitId: row.consumeUnit?.id ?? null,
  portionUnit: heldEntry(units, row.portionUnit),
  portionsPerTrackingUnit: row.portionsPerTrackingUnit,
  wholeOnlyUnitId: wholeOnlyUnitIdOf(row),
  remainingPortions: row.remainingPortions?.value ?? null,
  brandName: row.brand?.name ?? null,
  condition: row.condition,
  storageNotes: row.storageNotes,
  tags: row.tags,
  minQuantity: row.minQuantity?.value ?? null,
  restockQuantity: row.restockQuantity?.value ?? null,
  createdAt: row.createdAt,
});

const toPantryItemBatch = (
  row: PantryItemBatchRow,
  units: UnitIndex,
): PantryItemBatch => ({
  id: row.id,
  pantryItemId: row.pantryItemId,
  batchNumber: row.batchNumber,
  quantity: row.quantity.value,
  status: row.status,
  isOpened: row.isOpened,
  openedAt: row.openedAt,
  expiresOn: row.expiresOn,
  expiryKind: row.expiryKind,
  wasPastDateWhenFrozen: row.wasPastDateWhenFrozen,
  isExpiryManual: row.isExpiryManual,
  netWeight: row.packageSize?.value ?? null,
  netWeightUnit: unitOfAmount(units, row.packageSize),
  packageSize: measureOrNull(row.packageSize, units),
  remaining: measureOrNull(row.remaining, units),
  remainingNetWeight: row.remaining?.value ?? null,
  portionsPerTrackingUnit: row.portionsPerTrackingUnit,
  store: row.store && { id: row.store.id, name: row.store.name },
  unitPrice: row.unitPrice && {
    money: moneyOf(row.unitPrice.money),
    per: {
      quantity: row.unitPrice.per.value,
      unitId: row.unitPrice.per.unitId,
    },
  },
  totalPrice: row.totalPrice && moneyOf(row.totalPrice),
  totalCost: row.totalCost && moneyOf(row.totalCost),
  purchasedOn: row.purchase?.purchasedAt ?? null,
  createdAt: row.createdAt,
  depletedAt: row.depletedAt,
  notes: writtenNote(row.notes),
});

/** A stack's packages; null until the device holds the unit they count in. */
const breakdownOf = (
  breakdown: PantryItemRow['packageBreakdown'],
  units: UnitIndex,
): PackageBreakdown | null => {
  const contentUnit = breakdown && units.get(breakdown.contents.unitId);
  return breakdown && contentUnit
    ? {
        contentQuantity: breakdown.contents.value,
        contentUnit,
        perUnitNetWeight: breakdown.perUnit?.value ?? null,
        perUnitNetWeightUnit: heldEntry(units, breakdown.perUnit?.unit),
        totalNetWeight: breakdown.totalQuantity?.value ?? null,
        perUnit: measureOrNull(breakdown.perUnit, units),
        total: measureOrNull(breakdown.totalQuantity, units),
      }
    : null;
};

const toPantryItemDetail = (
  row: PantryItemRow,
  units: UnitIndex,
  categories: CategoryIndex,
): PantryItemDetail => ({
  ...toPantryItem(row, units),
  acquisitionMethod: row.acquisitionMethod,
  costPerUnit: row.unitCost && moneyOf(row.unitCost.money),
  totalCost: row.totalCost && moneyOf(row.totalCost),
  purchase: row.purchase && {
    purchasedAt: row.purchase.purchasedAt,
    totalPrice: row.purchase.totalPrice && moneyOf(row.purchase.totalPrice),
  },
  storeName: row.store?.name ?? null,
  earliestBatchExpiresOn: row.earliestBatchExpiresOn,
  packageSize: measureOrNull(row.packageSize, units),
  packageBreakdown: breakdownOf(row.packageBreakdown, units),
  entryImage: row.image && {
    url: row.image.url,
    source: row.image.source,
    catalogImageId: row.image.catalogImageId,
  },
  catalogItem: {
    id: row.item.id,
    canEdit: row.item.canEdit,
    canSuggest: row.item.canSuggest,
    imageUrl: row.item.imageUrl,
    photos: row.item.photos,
    categoryName:
      heldEntry(categories, row.item.categories[0]?.category)?.name ?? null,
    shelfLifeDays: row.item.shelfLifeDays,
    shelfLifeOpenedDays: row.item.shelfLifeOpenedDays,
    nutrition: toShownNutrition(row.item.shownNutrition),
  },
});

/** A stack as its detail screen shows it, live; null until it holds the row. */
export function usePantryItemDetail(
  id: string | null,
): PantryItemDetail | null {
  const row = useRow(PANTRY_ITEM_TABLE, id);
  const units = useUnitIndex();
  const categories = useCategoryIndex();
  return row ? toPantryItemDetail(row, units, categories) : null;
}

/** A pantry item the device holds, live; null until it holds the row. */
export function usePantryItem(id: string | null): PantryItem | null {
  const row = useRow(PANTRY_ITEM_TABLE, id);
  const units = useUnitIndex();
  return row ? toPantryItem(row, units) : null;
}

/**
 * Runs `changed` each time the server's copy of a pantry item moves: a feed
 * page or a write's answer landed, never a local edit.
 */
export function usePantryItemServerChange(
  id: string,
  changed: () => void,
): void {
  const state = useTableRead(
    heldReplica(),
    PANTRY_ITEM_TABLE.name,
    `pantryItem-server:${id}`,
    open => serverStateOf(open, [{ table: PANTRY_ITEM_TABLE.name, id }]),
    null,
  );
  useServerChange(state, changed);
}

/** `usePantryItem`, and once the device drops it the last it held: its list row draws it while it slides out. */
export function usePreservedPantryItem(id: string): PantryItem | null {
  const row = usePreservedValue(
    useRow(PANTRY_ITEM_TABLE, id) ?? undefined,
    null,
    id,
  );
  const units = useUnitIndex();
  return row ? toPantryItem(row, units) : null;
}

type RankedUnitRow = PantryItemRow['consumptionUnits'][number];

/** The ranked units the device holds the unit of, in their order. */
const rankedIn = (
  ranked: readonly RankedUnitRow[],
  units: UnitIndex,
): RankedUnit[] =>
  ranked.flatMap(({ unit: { id }, ...rank }) => {
    const unit = units.get(id);
    return unit
      ? [
          {
            unit,
            rank: rank.rank,
            defaultIncrement: rank.defaultIncrement?.value ?? null,
            isWholeContainer: rank.isWholeContainer,
          },
        ]
      : [];
  });

/** The measures an estimate reaches that the device holds the unit of. */
const estimatedIn = (
  estimated: PantryItemRow['estimatedConsumptionUnits'],
  units: UnitIndex,
): EstimatedUnit[] =>
  estimated.flatMap(({ unit: { id }, amountPerUnit: { value, unitId } }) => {
    const unit = units.get(id);
    return unit ? [{ unit, takes: { quantity: value, unitId } }] : [];
  });

/** A unit the device ranks itself, with no step the server chose for it. */
const rankedByDevice = (unit: CountedUnit, rank: number): RankedUnit => ({
  unit,
  rank,
  defaultIncrement: null,
  isWholeContainer: false,
});

/** What the device can offer for a stack made here: its own units, `own` first, and their like. */
const rankedHere = (
  own: readonly (string | undefined)[],
  units: UnitIndex,
  system: ReadingSystem,
): RankedUnit[] =>
  unitChoices(
    own.flatMap(id => {
      const unit = id ? units.get(id) : undefined;
      return unit ? [unit] : [];
    }),
    units,
    system,
  ).map(rankedByDevice);

/**
 * The units a stack is used and restocked in, live: as the server ranks them,
 * else, on a stack it has not answered, those the device converts itself. Null
 * until the device holds all of it.
 */
export function useStackUnits(
  id: string | null,
  system: ReadingSystem,
): StackUnits | null {
  const row = useRow(PANTRY_ITEM_TABLE, id);
  const units = useUnitIndex();
  if (!row) return null;
  const { trackingUnit, portionUnit, packageSize } = row;
  const use = rankedIn(row.consumptionUnits, units);
  const restock = rankedIn(row.restockUnits, units);
  // A use opens on what is inside a package, a restock on the package.
  const inside = [portionUnit?.id, packageSize?.unit.id];
  // A size entered here converts a measure before the server says it does.
  const measure = stackMeasureOf(row);
  const converts = ({ unit, takes }: EstimatedUnit) =>
    stackAmountIn(
      { quantity: 1, unitId: unit.id },
      takes.unitId,
      measure,
      units,
    ) !== null;
  const estimated = estimatedIn(row.estimatedConsumptionUnits, units);
  const converted = estimated
    .filter(converts)
    .map(({ unit }, index) => rankedByDevice(unit, use.length + index));
  return {
    use:
      use.length > 0
        ? [...use, ...converted]
        : rankedHere([...inside, trackingUnit.id], units, system),
    estimated: estimated.filter(unit => !converts(unit)),
    restock:
      restock.length > 0
        ? restock
        : rankedHere([trackingUnit.id, ...inside], units, system),
  };
}

/** A column an app update added reads as not held until the feed reads it. */
const heldWhole = (row: object) => absentFieldsOf(row).size === 0;

const STACK_TABLES = [PANTRY_ITEM_TABLE.name, UNIT_TABLE.name];
const BATCH_TABLES = [PANTRY_ITEM_BATCH_TABLE.name, UNIT_TABLE.name];

/** The rows of `ids` held whole, in that order. */
const readStacks = (
  store: RowStore,
  ids: readonly string[],
): PantryItemRow[] => {
  const byId = new Map(
    rowDb(store)
      .select()
      .from(pantryItemRows)
      .where(inArray(pantryItemRows.id, [...ids]))
      .all()
      .map(row => [row.id, row]),
  );
  return ids.flatMap(id => {
    const row = byId.get(id);
    return row && heldWhole(row) ? [row] : [];
  });
};

/** The stacks of `ids` the device holds whole, read once with no watcher. */
export function pantryItemsNow(ids: readonly string[]): readonly PantryItem[] {
  const store = heldReplica();
  if (!store || ids.length === 0) return [];
  const units = unitIndexIn(store);
  return readStacks(store, ids).map(row => toPantryItem(row, units));
}

/** The stacks of `ids` the device holds whole, live, in that order. */
export function usePantryItems(ids: readonly string[]): readonly PantryItem[] {
  return useTableRead<MappedRows<PantryItem>>(
    ids.length > 0 ? heldReplica() : null,
    STACK_TABLES,
    `pantryItems:${ids.join(',')}`,
    (store, previous) => {
      const units = unitIndexIn(store);
      return mapRows(
        readStacks(store, ids),
        previous,
        row => toPantryItem(row, units),
        units,
      );
    },
    NO_MAPPED_ROWS,
  ).values;
}

// A position's kind is the feed's string.
const PANTRY_KIND: string = SyncScopeKind.Pantry;

const NO_HELD_ITEMS: readonly HeldItem[] = [];

/**
 * Each item the held stacks name, once, newest stack first, with the unit and
 * brand its stack holds: what an item picker offers offline.
 */
export const useStackedItems = (): readonly HeldItem[] =>
  useTableRead(
    heldReplica(),
    [PANTRY_ITEM_TABLE.name, UNIT_TABLE.name, CATEGORY_TABLE.name],
    'stackedItems',
    store => {
      const units = unitIndexIn(store);
      const categories = categoryIndexIn(store);
      return dedupeById(
        rowDb(store)
          .select()
          .from(pantryItemRows)
          .orderBy(desc(pantryItemRows.createdAt), asc(pantryItemRows.id))
          .all()
          .filter(heldWhole)
          .map(({ item, itemName, trackingUnit, brand }): HeldItem => {
            const [first] = item.categories;
            const primary =
              item.categories.find(entry => entry.isPrimary) ?? first;
            const category = heldEntry(categories, primary?.category);
            return {
              id: item.id,
              name: itemName,
              imageUrl: item.imageUrl,
              unit: unitOfRow(units, trackingUnit),
              brand: brand && { id: brand.id, name: brand.name },
              category: category && { id: category.id, name: category.name },
            };
          }),
      );
    },
    NO_HELD_ITEMS,
  );

const PANTRY_ITEMS_IN_TABLES = [
  PANTRY_TABLE.name,
  PANTRY_ITEM_TABLE.name,
  REACH_TABLE,
  UNIT_TABLE.name,
];

/**
 * A pantry's stacks the device holds whole, live, newest added first;
 * `undefined` until the feed has read the pantry in full, and none once the
 * person's pantries are read and leave it out.
 */
export function usePantryItemsIn(
  pantryId: string | null,
): readonly PantryItem[] | undefined {
  const key = `pantryItemsIn:${pantryId ?? ''}`;
  const read = useTableRead<MappedRows<PantryItem> | null>(
    pantryId ? heldReplica() : null,
    PANTRY_ITEMS_IN_TABLES,
    key,
    (store, previous) => {
      if (!pantryId) return null;
      if (!holdsScope(store, pantryId)) {
        const reach = reachOf(store, PANTRY_KIND);
        return reach !== null && !reach.has(pantryId) ? NO_MAPPED_ROWS : null;
      }
      const units = unitIndexIn(store);
      return mapRows(
        rowDb(store)
          .select()
          .from(pantryItemRows)
          .where(eq(pantryItemRows.pantryId, pantryId))
          .orderBy(desc(pantryItemRows.createdAt), asc(pantryItemRows.id))
          .all()
          .filter(heldWhole),
        previous ?? undefined,
        row => toPantryItem(row, units),
        units,
      );
    },
    null,
  );
  return read?.values;
}

/**
 * A pantry's stacks the device holds whole, inside a read already open on the
 * replica, for a reader that filters, orders and counts them itself.
 */
export const readPantryItemsIn = (
  store: RowStore,
  pantryId: string,
): PantryItem[] => {
  const units = unitIndexIn(store);
  return rowDb(store)
    .select()
    .from(pantryItemRows)
    .where(eq(pantryItemRows.pantryId, pantryId))
    .all()
    .filter(heldWhole)
    .map(row => toPantryItem(row, units));
};

/**
 * The foods of the stacks `ids` that their pantries are out of, each with all
 * its stacks, read once with no watcher. A stack with none left whose food
 * another still holds is in none.
 */
export function foodsOutNow(
  ids: readonly string[],
  matching: Pick<FoodMatching, 'byName'>,
): PantryItem[][] {
  const store = heldReplica();
  if (!store) return [];
  const asked = new Set(ids);
  const pantryIds = new Set(pantryItemsNow(ids).map(stack => stack.pantryId));
  return [...pantryIds].flatMap(pantryId =>
    foodsOutIn(readPantryItemsIn(store, pantryId), matching).filter(food =>
      food.some(({ id }) => asked.has(id)),
    ),
  );
}

/** When each stack `which` names was stocked, and ran out, by its id. */
function readDaysOf(store: RowStore, which: SQL): Map<string, StockDays> {
  const db = rowDb(store);
  const stackIds = db
    .select({ id: pantryItemRows.id })
    .from(pantryItemRows)
    .where(which);
  const packages = new Map<
    string,
    { createdAt: string; depletedAt: string | null }[]
  >();
  for (const { stackId, ...arrived } of db
    .select({
      stackId: pantryItemBatchRows.pantryItemId,
      createdAt: pantryItemBatchRows.createdAt,
      depletedAt: pantryItemBatchRows.depletedAt,
    })
    .from(pantryItemBatchRows)
    .where(inArray(pantryItemBatchRows.pantryItemId, stackIds))
    .all()) {
    packages.set(stackId, [...(packages.get(stackId) ?? []), arrived]);
  }
  return new Map(
    db
      .select({
        id: pantryItemRows.id,
        createdAt: pantryItemRows.createdAt,
        updatedAt: pantryItemRows.updatedAt,
        held: pantryItemRows.heldQuantity,
      })
      .from(pantryItemRows)
      .where(which)
      .all()
      .map(({ id, held, ...stack }) => [
        id,
        stockDaysOf(
          { ...stack, heldQuantity: held.value },
          packages.get(id) ?? [],
        ),
      ]),
  );
}

/** The days of a pantry's stacks, inside a read already open on the replica. */
export const readStockDaysIn = (
  store: RowStore,
  pantryId: string,
): ReadonlyMap<string, StockDays> =>
  readDaysOf(store, eq(pantryItemRows.pantryId, pantryId));

/** The days as last read, while they say the same. */
const keptDays = (
  before: StockDays | null | undefined,
  days: StockDays | undefined,
): StockDays | null =>
  before &&
  days &&
  before.stockedAt === days.stockedAt &&
  before.ranOutAt === days.ranOutAt
    ? before
    : days ?? null;

const DAYS_TABLES = [PANTRY_ITEM_TABLE.name, PANTRY_ITEM_BATCH_TABLE.name];

/** When a stack was stocked, and ran out, live; null while it is not held. */
export function useStockDays(stackId: string | null): StockDays | null {
  return useTableRead<StockDays | null>(
    stackId ? heldReplica() : null,
    DAYS_TABLES,
    `stockDays:${stackId ?? ''}`,
    (store, previous) => {
      const days = readDaysOf(store, eq(pantryItemRows.id, stackId ?? ''));
      return keptDays(previous, days.get(stackId ?? ''));
    },
    null,
  );
}

/** The stacks with a package opened, inside a read already open on the replica. */
export const readOpenedStackIds = (store: RowStore): ReadonlySet<string> =>
  new Set(
    rowDb(store)
      .select({ stackId: pantryItemBatchRows.pantryItemId })
      .from(pantryItemBatchRows)
      .where(
        and(
          eq(pantryItemBatchRows.isOpened, true),
          eq(pantryItemBatchRows.status, BatchStatus.Active),
        ),
      )
      .all()
      .map(({ stackId }) => stackId),
  );

/** A pantry's stacks of one catalog item the device holds whole, live, oldest first. */
export function usePantryItemsOf(
  pantryId: string | null | undefined,
  itemId: string,
): readonly PantryItem[] {
  return useTableRead<MappedRows<PantryItem>>(
    pantryId ? heldReplica() : null,
    STACK_TABLES,
    `pantryItemsOf:${pantryId ?? ''}:${itemId}`,
    (store, previous) =>
      pantryId
        ? mapRows(
            rowDb(store)
              .select()
              .from(pantryItemRows)
              .where(
                and(
                  eq(pantryItemRows.pantryId, pantryId),
                  eq(pantryItemRows.itemId, itemId),
                ),
              )
              .orderBy(asc(pantryItemRows.createdAt), asc(pantryItemRows.id))
              .all()
              .filter(heldWhole),
            previous,
            row => toPantryItem(row, unitIndexIn(store)),
            unitIndexIn(store),
          )
        : NO_MAPPED_ROWS,
    NO_MAPPED_ROWS,
  ).values;
}

/** A batch the device holds, live; null until it holds all of it. */
export function usePantryItemBatch(id: string | null): PantryItemBatch | null {
  const row = useRow(PANTRY_ITEM_BATCH_TABLE, id);
  const units = useUnitIndex();
  return row ? toPantryItemBatch(row, units) : null;
}

/** The batches of a stack the device holds, read once with no watcher. */
export function batchesOfStackNow(
  pantryItemId: string,
): readonly PantryItemBatch[] {
  const store = heldReplica();
  if (!store) return [];
  const units = unitIndexIn(store);
  return rowDb(store)
    .select()
    .from(pantryItemBatchRows)
    .where(eq(pantryItemBatchRows.pantryItemId, pantryItemId))
    .all()
    .map(row => toPantryItemBatch(row, units));
}

/** The batches of these stacks the device holds, live, in no particular order. */
export function useBatchesOfStacks(
  pantryItemIds: readonly string[],
): readonly PantryItemBatch[] {
  return useTableRead<MappedRows<PantryItemBatch>>(
    pantryItemIds.length > 0 ? heldReplica() : null,
    BATCH_TABLES,
    `pantryItemBatches:${pantryItemIds.join(',')}`,
    (store, previous) =>
      mapRows(
        rowDb(store)
          .select()
          .from(pantryItemBatchRows)
          .where(inArray(pantryItemBatchRows.pantryItemId, [...pantryItemIds]))
          .orderBy(asc(pantryItemBatchRows.id))
          .all(),
        previous,
        row => toPantryItemBatch(row, unitIndexIn(store)),
        unitIndexIn(store),
      ),
    NO_MAPPED_ROWS,
  ).values;
}

/** One stack's batches the device holds, live. */
export function usePantryItemBatches(
  pantryItemId: string | null,
): readonly PantryItemBatch[] {
  return useBatchesOfStacks(pantryItemId ? [pantryItemId] : []);
}

/**
 * Opens a package of a batch today: `opened` of it where the person was asked.
 * It shows at once and is sent until the server answers; a refusal puts it back
 * and says so. Resolves whether it stands.
 */
export function useOpenPantryItemBatch() {
  const { t } = useTranslation('common');
  const settle: WriteSettle = { fallback: t('errors.openBatchFailed') };
  const markOpened = useLocalWrite(openPantryItemBatchWrite, settle);

  const openBatch = async (
    batchId: string,
    opened?: Amount,
  ): Promise<boolean> => {
    // The batch's own version is the lock, not its stack's.
    const batch = heldRow(PANTRY_ITEM_BATCH_TABLE, batchId);
    if (!batch) {
      await settleMutation(
        () => Promise.reject(new UnreadVersionError('PantryItemBatch')),
        { ...settle, document: openPantryItemBatchWrite.document },
      );
      return false;
    }
    const settled = await markOpened.send(
      {
        input: {
          batchId,
          sealedBatchId: generateEntityId(),
          ...(opened && {
            quantity: { value: opened.quantity, unit: { id: opened.unitId } },
          }),
          today: todayKey(),
          version: batch.version,
        },
      },
      {
        pantryItemId: batch.pantryItemId,
        entity: { __typename: 'PantryItemBatch', id: batchId },
        fields: { isOpened: true, openedAt: new Date().toISOString() },
      },
    );
    return settled.status !== 'failed';
  };

  return { openBatch };
}

/** The names of the stacks among `ids` the device holds, read once with no watcher. */
export function pantryItemNamesNow(
  ids: readonly string[],
): ReadonlyMap<string, string> {
  const store = heldReplica();
  if (!store || ids.length === 0) return new Map();
  return new Map(
    rowDb(store)
      .select({ id: pantryItemRows.id, name: pantryItemRows.itemName })
      .from(pantryItemRows)
      .where(inArray(pantryItemRows.id, [...ids]))
      .all()
      .map(row => [row.id, row.name]),
  );
}

/** Whether the device holds the stack, read once with no watcher. */
export const holdsPantryItem = (id: string): boolean =>
  heldRow(PANTRY_ITEM_TABLE, id) !== null;

/** How cold a held stack is kept, read once with no watcher. */
export const storageNowOf = (id: string): StackStorage | null => {
  const row = heldRow(PANTRY_ITEM_TABLE, id);
  return row && storageOf(row);
};

/** The stacks with a package opened, read once with no watcher. */
export const heldOpenedStackIds = (): ReadonlySet<string> => {
  const store = heldReplica();
  return store ? readOpenedStackIds(store) : new Set();
};

/** Whether any pantry the device holds has dated food, read once. */
export const holdsDatedFood = (): boolean => {
  const store = heldReplica();
  if (!store) return false;
  const [dated] = rowDb(store)
    .select({ id: pantryItemRows.id })
    .from(pantryItemRows)
    .where(isNotNull(pantryItemRows.expiresOn))
    .limit(1)
    .all();
  return dated !== undefined;
};

/**
 * An amount stated in `unitId` in its stack's own unit; null when neither the
 * units nor the stack say how the two compare.
 */
export function useInTrackingUnit() {
  return inTrackingUnit;
}

/** The stack an add would duplicate, and what a restock of it moves. */
export interface HeldPantryItemDuplicate {
  existingPantryItemId: string;
  existingPantryItemIds: string[];
  quantity: number | null;
}

interface HeldUnit {
  readonly id: string;
  readonly type: UnitType;
}

/** The pantry's stacks the device holds, read once with no watcher. */
function heldStacksIn(pantryId: string | null | undefined): PantryItemRow[] {
  const store = heldReplica();
  if (!store || !pantryId) return [];
  return rowDb(store)
    .select()
    .from(pantryItemRows)
    .where(eq(pantryItemRows.pantryId, pantryId))
    .all();
}

/** Oldest first; ISO times order as text. */
function byOldest(a: PantryItemRow, b: PantryItemRow): number {
  if (a.createdAt === b.createdAt) return 0;
  return a.createdAt < b.createdAt ? -1 : 1;
}

/**
 * The held stack an add of `match` would duplicate, so an add needs no round
 * trip: offline the server cannot answer, and on replay its refusal carries
 * no ids. The server's key is `(pantryId, itemId, unitId)` among active
 * stacks; `itemName` stands in only for a caller with no catalog id. No
 * `unitId` matches any unit, the oldest stack first.
 */
export function findHeldPantryItemDuplicate(
  pantryId: string | null | undefined,
  match: {
    itemId?: string | null;
    itemName?: string | null;
    unitId?: string | null;
  },
): HeldPantryItemDuplicate | null {
  const itemId = match.itemId ?? null;
  const unitId = match.unitId ?? null;
  const itemName = foodNameKey(match.itemName ?? '');
  if (!itemId && !itemName) return null;

  for (const stack of heldStacksIn(pantryId).sort(byOldest)) {
    const matched = itemId
      ? stack.itemId === itemId
      : foodNameKey(stack.itemName) === itemName;
    if (matched && (!unitId || stack.trackingUnit.id === unitId)) {
      return {
        existingPantryItemId: stack.id,
        existingPantryItemIds: [stack.id],
        quantity: stack.quantity.value,
      };
    }
  }
  return null;
}

/** What an add put in a pantry, as the device shows it. */
export interface AddedStock {
  readonly stack: PantryItem;
  /** How much went in, in the unit it was added in. */
  readonly amount: Amount;
  /** It went into stock already held, on a phone that owns its rows. */
  readonly hasJoined: boolean;
  /** More of the food is held, so the server may join it to that. */
  readonly mayJoin: boolean;
}

/**
 * Where the add of stack `id` landed: the stack it made, or the one whose
 * package it became, which carries its id.
 */
export function addedStockNow(id: string): AddedStock | null {
  const [made] = pantryItemsNow([id]);
  if (made) {
    return {
      stack: made,
      amount: { quantity: made.heldQuantity, unitId: made.unitId },
      hasJoined: false,
      mayJoin: heldStacksIn(made.pantryId).some(
        stack =>
          stack.id !== id &&
          sameFood({ itemId: stack.itemId, name: stack.itemName }, made),
      ),
    };
  }
  const batch = heldRow(PANTRY_ITEM_BATCH_TABLE, id);
  const [joined] = batch ? pantryItemsNow([batch.pantryItemId]) : [];
  return batch && joined
    ? {
        stack: joined,
        amount: { quantity: batch.quantity.value, unitId: joined.unitId },
        hasJoined: true,
        mayJoin: false,
      }
    : null;
}

/** The stack a write's answer says it landed on, read once with no watcher. */
export function answeredStackNow(data: unknown): PantryItem | null {
  const id = answeredStackId(data);
  return id ? pantryItemsNow([id])[0] ?? null : null;
}

/** A pantry's stacks of `itemId` that hold some of it, oldest first, read once with no watcher. */
export const heldStackIdsOf = (
  pantryId: string | null | undefined,
  itemId: string,
): string[] =>
  heldStacksIn(pantryId)
    .filter(stack => stack.itemId === itemId && stack.heldQuantity.value > 0)
    .sort(byOldest)
    .map(stack => stack.id);

const unitOf = (stack: PantryItemRow, units: UnitIndex): HeldUnit | null => {
  const unit = units.get(stack.trackingUnit.id);
  return unit ? { id: unit.id, type: unit.type } : null;
};

/** The unit a held stack is counted in; null when the device holds none. */
export function readStackUnit(pantryItemId: string): HeldUnit | null {
  const store = heldReplica();
  const row = store
    ? rowDb(store)
        .select()
        .from(pantryItemRows)
        .where(eq(pantryItemRows.id, pantryItemId))
        .get()
    : undefined;
  return row ? unitOf(row, unitIndexIn(store)) : null;
}

/**
 * The unit the pantry holds `itemId` in, a counted stack first: an item can be
 * held both by the carton and in mL. Null when the device holds no stack of it.
 */
export function readHeldStackUnit(
  pantryId: string | null | undefined,
  itemId: string,
): HeldUnit | null {
  const index = unitIndexIn(heldReplica());
  const units = heldStacksIn(pantryId)
    .filter(stack => stack.itemId === itemId)
    .flatMap(stack => unitOf(stack, index) ?? []);
  return units.find(unit => unit.type === 'COUNT') ?? units[0] ?? null;
}
