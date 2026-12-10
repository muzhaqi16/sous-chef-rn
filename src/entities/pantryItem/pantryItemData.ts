import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import type { UnitType } from '#domain/measure';
import type { Unit as ReferenceUnit } from '#domain/reference';
import { toShownNutrition } from '#domain/nutrition';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { useTranslation } from '#i18n';
import { heldReplica } from '#replica/heldReplica';
import { holdsScope, REACH_TABLE, reachOf } from '#replica/localReplica';
import { mapRows, NO_MAPPED_ROWS, type MappedRows } from '#replica/mapRows';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { absentFieldsOf } from '#replica/rowTables';
import { useTableRead } from '#replica/useLiveRows';
import { heldRow, useRow } from '#replica/useRow';
import {
  type CategoryIndex,
  categoryIndexIn,
  useCategoryIndex,
} from '#entities/category/categoryData';
import {
  type UnitIndex,
  unitIndexIn,
  unitOfRow,
  useUnitIndex,
} from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';
import { dedupeById } from '#utils/dedupeById';
import type { HeldItem } from '#domain/items/itemSuggestion';
import { CATEGORY_TABLE } from '#entities/category/categoryRows.generated';
import { UNIT_TABLE } from '#entities/unit/unitRows.generated';
import type {
  PantryItem,
  PantryItemBatch,
  RankedUnit,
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
import { openPantryItemBatchWrite } from './pantryItemWrites';
import { inTrackingUnit } from './stock';
import { todayKey } from '#utils/dateUtils';

/** A stack as the app reads it; null until the device holds the unit it is in. */
const toPantryItem = (
  row: PantryItemRow,
  units: UnitIndex,
): PantryItem | null => {
  const unit = unitOfRow(units, row.unit);
  return unit ? stackOf(row, unit, units) : null;
};

const stackOf = (
  row: PantryItemRow,
  unit: ReferenceUnit,
  units: UnitIndex,
): PantryItem => ({
  id: row.id,
  pantryId: row.pantryId,
  itemId: row.itemId,
  name: row.itemName,
  quantity: row.quantity,
  unit,
  displayUnit: heldEntry(units, row.displayUnit),
  netWeightUnit: heldEntry(units, row.netWeightUnit),
  portionUnitId: row.portionUnitId,
  amountLeft: row.amountLeft,
  displayAmount: {
    quantity: row.displayAmount.quantity,
    unitId: row.displayAmount.unit.id,
  },
  remaining: row.remaining,
  remainingNetWeight: row.remainingNetWeight,
  lastUsedAt: row.lastUsedAt,
  image: {
    entryImage: row.image
      ? { url: row.image.url, source: row.image.source }
      : null,
    renditions: row.item.images.map(({ kind, url }) => ({ kind, url })),
    originalUrl: row.item.imageUrl,
  },
  heldQuantity: row.heldQuantity,
  isLowStock: row.isLowStock,
  expiresOn: row.expiresOn,
  expiryKind: row.expiryKind,
  storageLocationId: row.storageLocation?.id ?? null,
  storageLocationName: row.storageLocation?.name ?? null,
  fullPackages: row.stockBreakdown.fullPackages,
  activeBatchCount: row.activeBatchCount,
  netWeight: row.netWeight,
  consumeUnitId: row.consumeUnit?.id ?? null,
  portionUnit: heldEntry(units, row.portionUnit),
  portionsPerTrackingUnit: row.portionsPerTrackingUnit,
  remainingPortions: row.remainingPortions,
  brandName: row.brand?.name ?? null,
  storageState: row.storageState,
  condition: row.condition,
  storageNotes: row.storageNotes,
  tags: row.tags,
  minQuantity: row.minQuantity,
  restockQuantity: row.restockQuantity,
  createdAt: row.createdAt,
});

const toPantryItemBatch = (row: PantryItemBatchRow): PantryItemBatch => ({
  id: row.id,
  pantryItemId: row.pantryItemId,
  batchNumber: row.batchNumber,
  quantity: row.quantity,
  status: row.status,
  isOpened: row.isOpened,
  expiresOn: row.expiresOn,
  expiryKind: row.expiryKind,
  expiresAtIsManual: row.expiresAtIsManual,
  netWeight: row.netWeight,
  packageSize: row.packageSize,
  remaining: row.remaining,
  remainingNetWeight: row.remainingNetWeight,
  storeName: row.store?.name ?? null,
  costPerUnit: row.costPerUnit,
  totalCost: row.totalCost,
  purchasedOn: row.purchase?.purchaseDate ?? null,
  createdAt: row.createdAt,
  depletedAt: row.depletedAt,
  notes: row.notes,
});

/** A stack's packages; null until the device holds the unit they count in. */
const breakdownOf = (
  breakdown: PantryItemRow['packageBreakdown'],
  units: UnitIndex,
): PackageBreakdown | null => {
  const contentUnit = breakdown && units.get(breakdown.contentUnit.id);
  return breakdown && contentUnit
    ? {
        count: breakdown.count,
        contentUnit,
        perUnitNetWeight: breakdown.perUnitNetWeight,
        perUnitNetWeightUnit: heldEntry(units, breakdown.perUnitNetWeightUnit),
        totalNetWeight: breakdown.totalNetWeight,
        perUnit: breakdown.perUnit,
        total: breakdown.total,
      }
    : null;
};

const toPantryItemDetail = (
  row: PantryItemRow,
  units: UnitIndex,
  categories: CategoryIndex,
): PantryItemDetail | null => {
  const stack = toPantryItem(row, units);
  return stack && detailOf(row, stack, units, categories);
};

const detailOf = (
  row: PantryItemRow,
  stack: PantryItem,
  units: UnitIndex,
  categories: CategoryIndex,
): PantryItemDetail => ({
  ...stack,
  acquisitionMethod: row.acquisitionMethod,
  costPerUnit: row.costPerUnit,
  totalCost: row.totalCost,
  purchase: row.purchase && {
    purchaseDate: row.purchase.purchaseDate,
    totalPrice: row.purchase.totalPrice,
  },
  storeName: row.store?.name ?? null,
  earliestBatchExpiresOn: row.earliestBatchExpiresOn,
  stillGoodStepDays: row.stillGoodStepDays,
  stillGoodKind: row.stillGoodKind,
  packageSize: row.packageSize,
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

/** A stack as its detail screen shows it, live; null until it holds all of it. */
export function usePantryItemDetail(
  id: string | null,
): PantryItemDetail | null {
  const row = useRow(PANTRY_ITEM_TABLE, id);
  const units = useUnitIndex();
  const categories = useCategoryIndex();
  return row ? toPantryItemDetail(row, units, categories) : null;
}

/** A pantry item the device holds, live; null until it holds all of it. */
export function usePantryItem(id: string | null): PantryItem | null {
  const row = useRow(PANTRY_ITEM_TABLE, id);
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
            defaultIncrement: rank.defaultIncrement,
            commonFractions: rank.commonFractions,
            isWholeContainer: rank.isWholeContainer,
          },
        ]
      : [];
  });

/**
 * The units the server ranks for using and restocking a stack, live; null
 * until the device holds all of it.
 */
export function useStackUnits(id: string | null): StackUnits | null {
  const row = useRow(PANTRY_ITEM_TABLE, id);
  const units = useUnitIndex();
  return row
    ? {
        use: rankedIn(row.consumptionUnits, units),
        restock: rankedIn(row.restockUnits, units),
      }
    : null;
}

/** A column an app update added reads as not held until the feed reads it. */
const heldWhole = (row: object) => absentFieldsOf(row).size === 0;

const STACK_TABLES = [PANTRY_ITEM_TABLE.name, UNIT_TABLE.name];

/** The stacks of `ids` the device holds whole, live, in that order. */
export function usePantryItems(ids: readonly string[]): readonly PantryItem[] {
  return useTableRead<MappedRows<PantryItem>>(
    ids.length > 0 ? heldReplica() : null,
    STACK_TABLES,
    `pantryItems:${ids.join(',')}`,
    (store, previous) => {
      const units = unitIndexIn(store);
      const byId = new Map(
        rowDb(store)
          .select()
          .from(pantryItemRows)
          .where(inArray(pantryItemRows.id, [...ids]))
          .all()
          .map(row => [row.id, row]),
      );
      const rows = ids.flatMap(id => {
        const row = byId.get(id);
        return row && heldWhole(row) ? [row] : [];
      });
      return mapRows(rows, previous, row => toPantryItem(row, units), units);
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
          .map(({ item, itemName, unit, brand }): HeldItem => {
            const [first] = item.categories;
            const primary =
              item.categories.find(entry => entry.isPrimary) ?? first;
            const category = heldEntry(categories, primary?.category);
            return {
              id: item.id,
              name: itemName,
              imageUrl: item.imageUrl,
              unit: unitOfRow(units, unit),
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
    .flatMap(row => toPantryItem(row, units) ?? []);
};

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
  return row ? toPantryItemBatch(row) : null;
}

/** A stack's batches the device holds, live, in no particular order. */
export function usePantryItemBatches(
  pantryItemId: string | null,
): readonly PantryItemBatch[] {
  return useTableRead<MappedRows<PantryItemBatch>>(
    pantryItemId ? heldReplica() : null,
    PANTRY_ITEM_BATCH_TABLE.name,
    `pantryItemBatches:${pantryItemId ?? ''}`,
    (store, previous) =>
      pantryItemId
        ? mapRows(
            rowDb(store)
              .select()
              .from(pantryItemBatchRows)
              .where(eq(pantryItemBatchRows.pantryItemId, pantryItemId))
              .orderBy(asc(pantryItemBatchRows.id))
              .all(),
            previous,
            toPantryItemBatch,
          )
        : NO_MAPPED_ROWS,
    NO_MAPPED_ROWS,
  ).values;
}

/**
 * Marks a batch opened today. It shows at once and is sent until the server
 * answers; a refusal puts it back and says so. Resolves whether it stands.
 */
export function useOpenPantryItemBatch() {
  const { t } = useTranslation();
  const markOpened = useLocalWrite(openPantryItemBatchWrite, {
    fallback: t('errors.openBatchFailed'),
  });

  const openBatch = async (batchId: string): Promise<boolean> => {
    const settled = await markOpened.send(
      {
        input: {
          id: batchId,
          today: todayKey(),
        },
      },
      {
        entity: { __typename: 'PantryItemBatch', id: batchId },
        fields: { isOpened: true, openedAt: new Date().toISOString() },
      },
    );
    return settled.status !== 'failed';
  };

  return { openBatch };
}

/** Whether the device holds the stack, read once with no watcher. */
export const holdsPantryItem = (id: string): boolean =>
  heldRow(PANTRY_ITEM_TABLE, id) !== null;

/**
 * An amount stated in `unitId` in its stack's own unit; null when no factor
 * between the two is known.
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

const normalizeName = (name: string | null | undefined): string =>
  (name ?? '').trim().toLowerCase();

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
  const itemName = normalizeName(match.itemName);
  if (!itemId && !itemName) return null;

  for (const stack of heldStacksIn(pantryId).sort(byOldest)) {
    const matched = itemId
      ? stack.itemId === itemId
      : normalizeName(stack.itemName) === itemName;
    if (matched && (!unitId || stack.unit.id === unitId)) {
      return {
        existingPantryItemId: stack.id,
        existingPantryItemIds: [stack.id],
        quantity: stack.quantity,
      };
    }
  }
  return null;
}

const unitOf = (stack: PantryItemRow, units: UnitIndex): HeldUnit | null => {
  const unit = units.get(stack.unit.id);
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
