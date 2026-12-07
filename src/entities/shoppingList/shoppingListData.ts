import { asc, eq, inArray } from 'drizzle-orm';
import { readInRow } from '#apollo/feed/readInRow';
import { toShownNutrition } from '#domain/nutrition';
import { heldReplica } from '#replica/heldReplica';
import { mapRows, NO_MAPPED_ROWS, type MappedRows } from '#replica/mapRows';
import { rowDb } from '#replica/rowDb';
import { absentFieldsOf } from '#replica/rowTables';
import { useTableRead } from '#replica/useLiveRows';
import { useRow } from '#replica/useRow';
import type {
  EditedLine,
  LineDetail,
  ListedLine,
  ShoppingListLine,
} from './domain/listLine';
import type { ShoppingList } from './domain/shoppingList';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
  shoppingListItemRows,
  shoppingListRows,
  type ShoppingListItemRow,
  type ShoppingListRow,
} from './listRows.generated';
import { toListedLine } from './listedLine';

const toShoppingList = (row: ShoppingListRow): ShoppingList => ({
  id: row.id,
  name: row.name,
  currency: row.currency,
  tracksPrices: row.priceTracking,
});

const toShoppingListLine = (row: ShoppingListItemRow): ShoppingListLine => ({
  id: row.id,
  name: row.itemName ?? '',
});

const nameRef = (ref: { id: string; name: string } | null) =>
  ref && { id: ref.id, name: ref.name };

const toEditedLine = (row: ShoppingListItemRow): EditedLine => ({
  id: row.id,
  itemName: row.itemName,
  quantity: row.quantity,
  quantityInput: row.quantityInput,
  unitName: row.unitName,
  unitId: row.unit?.id ?? null,
  notes: row.notes,
  category: row.category,
  priority: row.priority,
  estimatedPrice: row.priceEstimate.estimated,
  preferredStore: nameRef(row.storeInfo.preferredStore),
  brand: nameRef(row.brand),
  netWeight: row.netWeight,
  netWeightUnit: row.netWeightUnit,
});

const toLineDetail = (row: ShoppingListItemRow): LineDetail => ({
  id: row.id,
  itemName: row.itemName,
  quantity: row.quantity,
  quantityInput: row.quantityInput,
  unitName: row.unitName,
  category: row.category,
  priority: row.priority,
  notes: row.notes,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  brand: nameRef(row.brand),
  netWeight: row.netWeight,
  netWeightUnit: row.netWeightUnit,
  estimatedPrice: row.priceEstimate.estimated,
  preferredStore: nameRef(row.storeInfo.preferredStore),
  purchaseInfo: row.purchaseInfo,
  purchaseHistory: row.purchaseHistory,
  addedBy: row.addedBy,
  lastEditedBy: row.lastEditedBy,
  origin: row.source.addedContext,
  fromMealPlan: row.source.isFromMealPlan,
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
    displayUnit: row.item.displayUnit,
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

/** One line the device holds, live, as its cell shows it; null until it holds all of it. */
export function useListedLine(id: string | null): ListedLine | null {
  const row = useRow(SHOPPING_LIST_ITEM_TABLE, id);
  return row ? toListedLine(row) : null;
}

/** One line the device holds, live, as its edit form opens on it; null until it holds all of it. */
export function useEditedLine(id: string | null): EditedLine | null {
  const row = useRow(SHOPPING_LIST_ITEM_TABLE, id);
  return row ? toEditedLine(row) : null;
}

/** One line the device holds, live, as its detail shows it; null until it holds all of it. */
export function useLineDetail(id: string | null): LineDetail | null {
  const row = useRow(SHOPPING_LIST_ITEM_TABLE, id);
  return row ? toLineDetail(row) : null;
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

/** A list's lines the device holds whole, live, as the list orders them: to buy first. */
export function useShoppingListLines(
  listId: string | null,
): readonly ShoppingListLine[] {
  return useTableRead<MappedRows<ShoppingListLine>>(
    listId ? heldReplica() : null,
    SHOPPING_LIST_ITEM_TABLE.name,
    `shoppingListLines:${listId ?? ''}`,
    (store, previous) =>
      listId
        ? mapRows(
            rowDb(store)
              .select()
              .from(shoppingListItemRows)
              .where(eq(shoppingListItemRows.listId, listId))
              .orderBy(
                asc(shoppingListItemRows.isPurchased),
                asc(shoppingListItemRows.sortOrder),
                asc(shoppingListItemRows.id),
              )
              .all()
              .filter(heldWhole),
            previous,
            toShoppingListLine,
          )
        : NO_MAPPED_ROWS,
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
