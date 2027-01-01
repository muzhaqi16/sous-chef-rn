import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { readInRow } from '#apollo/feed/readInRow';
import type { Amount } from '#domain/measure';
import { toShownNutrition } from '#domain/nutrition';
import type { NamedFood } from '#domain/sameFood';
import { heldReplica } from '#replica/heldReplica';
import { mapRows, NO_MAPPED_ROWS, type MappedRows } from '#replica/mapRows';
import { rowDb } from '#replica/rowDb';
import { absentFieldsOf } from '#replica/rowTables';
import { useTableRead } from '#replica/useLiveRows';
import { heldRow, useRow } from '#replica/useRow';
import type { EditedLine, LineDetail, ListedLine } from './domain/listLine';
import type { ShoppingList } from './domain/shoppingList';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
  shoppingListItemRows,
  shoppingListRows,
  type ShoppingListItemRow,
  type ShoppingListRow,
} from './listRows.generated';
import { estimatedPriceOf, linePurchaseOf, toListedLine } from './listedLine';
import { rankOfPriority } from './linePriority';
import { lineUnitIdOf } from './lineQuantity';
import {
  type UnitIndex,
  unitIndexIn,
  unitOfAmount,
  unitOfRow,
  useUnitIndex,
} from '#entities/unit/unitData';
import { UNIT_TABLE } from '#entities/unit/unitRows.generated';
import type { HeldItem } from '#domain/items/itemSuggestion';
import { dedupeById } from '#utils/dedupeById';
import { heldEntry } from '#utils/heldEntry';
import { usePreservedValue } from '#hooks/utils/usePreservedValue';

const toShoppingList = (row: ShoppingListRow): ShoppingList => ({
  id: row.id,
  name: row.name,
  currencyCode: row.currencyCode,
  tracksPrices: row.isPriceTrackingEnabled,
});

const nameRef = (ref: { id: string; name: string } | null) =>
  ref && { id: ref.id, name: ref.name };

/**
 * How a line's unit reads: its label, else its unit's symbol, as the server
 * answers it. A line made on the device holds no label until then.
 */
const unitLabelOf = (
  row: ShoppingListItemRow,
  units: UnitIndex,
): string | null =>
  row.unitLabel ?? units.get(lineUnitIdOf(row) ?? '')?.symbol ?? null;

const toEditedLine = (
  row: ShoppingListItemRow,
  units: UnitIndex,
): EditedLine => ({
  id: row.id,
  itemName: row.itemName,
  quantity: row.quantity?.value ?? null,
  quantityInput: row.quantityInput,
  unitLabel: unitLabelOf(row, units),
  unitId: lineUnitIdOf(row),
  notes: row.notes,
  categoryName: row.categoryName,
  priority: rankOfPriority(row.priority),
  estimatedPrice: estimatedPriceOf(row.priceEstimate),
  preferredStore: nameRef(row.storeInfo.preferredStore),
  brand: nameRef(row.brand),
  netWeight: row.packageSize?.value ?? null,
  netWeightUnit: heldEntry(units, row.packageSize?.unit),
});

const toLineDetail = (
  row: ShoppingListItemRow,
  units: UnitIndex,
): LineDetail => ({
  id: row.id,
  itemName: row.itemName,
  quantity: row.quantity?.value ?? null,
  quantityInput: row.quantityInput,
  unitLabel: unitLabelOf(row, units),
  categoryName: row.categoryName,
  priority: rankOfPriority(row.priority),
  notes: row.notes,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  brand: nameRef(row.brand),
  netWeight: row.packageSize?.value ?? null,
  netWeightUnit: heldEntry(units, row.packageSize?.unit),
  estimatedPrice: estimatedPriceOf(row.priceEstimate),
  preferredStore: nameRef(row.storeInfo.preferredStore),
  purchaseInfo: linePurchaseOf(row.purchaseInfo),
  purchaseHistory: {
    wasPreviouslyPurchased: row.purchaseHistory.wasPreviouslyPurchased,
    purchaseCount: row.purchaseHistory.purchaseCount,
    lastPurchasedAt: row.purchaseHistory.lastPurchasedAt,
  },
  addedBy: row.addedBy,
  lastEditedBy: row.lastEditedBy,
  origin: row.sourceInfo.addedContext,
  fromMealPlan: row.sourceInfo.isFromMealPlan,
  image: row.image && {
    url: row.image.url,
    source: row.image.source,
    catalogImageId: row.image.catalogImageId,
  },
  item: row.item && {
    id: row.item.id,
    canEdit: row.item.canEdit,
    canSuggest: row.item.canSuggest,
    imageUrl: row.item.imageUrl,
    images: row.item.images,
    photos: row.item.photos,
    displayUnit: unitOfAmount(units, row.item.netWeight),
    nutrition: toShownNutrition(row.item.shownNutrition),
  },
});

/** A column an app update added reads as not held until the feed reads it. */
const heldWhole = (row: object) => absentFieldsOf(row).size === 0;

/** A list the device holds, live; null until it holds all of it. */
export function useShoppingList(id: string | null): ShoppingList | null {
  const row = useRow(SHOPPING_LIST_TABLE, id);
  return row ? toShoppingList(row) : null;
}

/** The home a held list belongs to, read once with no watcher; null for none. */
export const heldListHomeId = (id: string): string | null =>
  heldRow(SHOPPING_LIST_TABLE, id)?.homeId ?? null;

/** A held list's name, read once with no watcher; null for none. */
export const heldListName = (id: string): string | null =>
  heldRow(SHOPPING_LIST_TABLE, id)?.name ?? null;

/** A line left to buy: the food it names, how much of it, and its note. */
interface LineToBuy extends NamedFood {
  readonly id: string;
  readonly amount: Amount | null;
  readonly notes: string | null;
}

/** The lines a held list has left to buy, read once with no watcher. */
export function heldLinesToBuy(listId: string): readonly LineToBuy[] {
  const store = heldReplica();
  if (!store) return [];
  return rowDb(store)
    .select()
    .from(shoppingListItemRows)
    .where(
      and(
        eq(shoppingListItemRows.listId, listId),
        eq(shoppingListItemRows.isPurchased, false),
      ),
    )
    .all()
    .filter(heldWhole)
    .map(({ id, item, itemName, quantity, notes }) => ({
      id,
      itemId: item?.id ?? null,
      name: itemName ?? '',
      amount: quantity && {
        quantity: quantity.value,
        unitId: quantity.unitId,
      },
      notes,
    }));
}

/** One line the device holds, live, as its cell shows it; null until it holds all of it. */
export function useListedLine(id: string | null): ListedLine | null {
  const row = useRow(SHOPPING_LIST_ITEM_TABLE, id);
  const units = useUnitIndex();
  return row ? toListedLine(row, units) : null;
}

/** `useListedLine`, and once the device drops it the last it held: its list row draws it while it slides out. */
export function usePreservedListedLine(id: string): ListedLine | null {
  const row = usePreservedValue(
    useRow(SHOPPING_LIST_ITEM_TABLE, id) ?? undefined,
    null,
    id,
  );
  const units = useUnitIndex();
  return row ? toListedLine(row, units) : null;
}

/** One line the device holds, live, as its edit form opens on it; null until it holds all of it. */
export function useEditedLine(id: string | null): EditedLine | null {
  const row = useRow(SHOPPING_LIST_ITEM_TABLE, id);
  const units = useUnitIndex();
  return row ? toEditedLine(row, units) : null;
}

/** One line the device holds, live, as its detail shows it; null until it holds all of it. */
export function useLineDetail(id: string | null): LineDetail | null {
  const row = useRow(SHOPPING_LIST_ITEM_TABLE, id);
  const units = useUnitIndex();
  return row ? toLineDetail(row, units) : null;
}

/** The lists of `ids` the device holds whole, live, in that order. */
export function useShoppingLists(
  ids: readonly string[],
): readonly ShoppingList[] {
  return useTableRead<MappedRows<ShoppingList>>(
    ids.length > 0 ? heldReplica() : null,
    SHOPPING_LIST_TABLE.name,
    `shoppingLists:${ids.join(',')}`,
    (store, previous) => {
      const byId = new Map(
        rowDb(store)
          .select()
          .from(shoppingListRows)
          .where(inArray(shoppingListRows.id, [...ids]))
          .all()
          .map(row => [row.id, row]),
      );
      const rows = ids.flatMap(id => {
        const row = byId.get(id);
        return row && heldWhole(row) ? [row] : [];
      });
      return mapRows(rows, previous, toShoppingList);
    },
    NO_MAPPED_ROWS,
  ).values;
}

/**
 * A list the person has just come to reach, once the feed reads it in; null
 * when the pass ends without it (offline, or a read that failed).
 */
export async function readInShoppingList(
  id: string,
): Promise<ShoppingList | null> {
  const row = await readInRow(SHOPPING_LIST_TABLE, id);
  return row ? toShoppingList(row) : null;
}

const NO_HELD_ITEMS: readonly HeldItem[] = [];

/**
 * Each catalog item the held list lines name, once, newest line first, with
 * the unit and brand its line holds: what an item picker offers offline.
 */
export const useListedItems = (): readonly HeldItem[] =>
  useTableRead(
    heldReplica(),
    [SHOPPING_LIST_ITEM_TABLE.name, UNIT_TABLE.name],
    'listedItems',
    store => {
      const units = unitIndexIn(store);
      return dedupeById(
        rowDb(store)
          .select()
          .from(shoppingListItemRows)
          .orderBy(
            desc(shoppingListItemRows.createdAt),
            asc(shoppingListItemRows.id),
          )
          .all()
          .flatMap(({ item, itemName, quantity, brand }): HeldItem[] =>
            item && itemName
              ? [
                  {
                    id: item.id,
                    name: itemName,
                    imageUrl: item.imageUrl,
                    unit: quantity && unitOfRow(units, quantity.unit),
                    brand: brand && { id: brand.id, name: brand.name },
                    category: null,
                  },
                ]
              : [],
          ),
      );
    },
    NO_HELD_ITEMS,
  );
