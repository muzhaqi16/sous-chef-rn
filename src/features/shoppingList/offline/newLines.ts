/** New lists and lines in the app's values, as the server takes them and as they show meanwhile. */
import { ADD_ITEMS_BATCH_LIMIT } from './createShoppingListRow';
import type { NewListLine } from '#entities/shoppingList/domain/listLine';
import type { NewShoppingList } from '#entities/shoppingList/domain/shoppingList';
import {
  createLocalShoppingListItem,
  type LocalShoppingListItem,
} from '#entities/shoppingList/items';
import type { CreateListInputs } from '#entities/shoppingList/localWrites';
import type { CreateShoppingListMutationVariables } from '#features/shoppingList/graphql/shoppingList.generated';
import { lineUnitFields } from '#features/shoppingList/utils/lineUnit';
import type { LineRequest } from '#entities/shoppingList/domain/lineAdd';
import { AddedContext } from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { itemIdOf, typedItemRef } from '#utils/refInput';
import { currencyAmountInputOf } from '#entities/currency/moneyInput';
import { addedLineInput } from './lineInputs';

const t = translateIn('shoppingList');

/** A line as a write asks for it, under the id the device minted for it. */
type SentLine = LineRequest & { readonly id: string };

/** Lines as a write sends them, each with the row it shows until the server answers. */
export interface LinesToSend<TItem> {
  items: readonly TItem[];
  rowOf: (item: TItem) => LocalShoppingListItem | null;
}

/** A new list's create, and what it shows until the server answers. */
export interface NewListWrite {
  variables: CreateShoppingListMutationVariables;
  inputs: CreateListInputs;
}

/** The lines one write carries, and the rest, for batch adds after it. */
export const firstWrite = <T>(lines: readonly T[]) => ({
  carried: lines.slice(0, ADD_ITEMS_BATCH_LIMIT),
  rest: lines.slice(ADD_ITEMS_BATCH_LIMIT),
});

/** What a line states beside its name and amount, each detail it lacks left out. */
function detailsOf(line: NewListLine): Partial<LineRequest> {
  const { brandName, netWeight, netWeightUnitId, priority } = line;
  const { estimatedPrice, preferredStore, movedToAisle } = line;
  return {
    ...(brandName && { brand: { name: brandName } }),
    ...(netWeight != null &&
      netWeightUnitId && { netWeight: { netWeight, netWeightUnitId } }),
    ...(priority != null && { priority }),
    ...(estimatedPrice && { pricing: { estimatedPrice } }),
    ...((preferredStore ?? movedToAisle) && {
      storePrefs: {
        ...(preferredStore && { preferredStoreId: preferredStore.id }),
        ...(movedToAisle && { storeDepartmentOverride: movedToAisle }),
      },
    }),
  };
}

/** `lines` under `listId`: each names its catalog item, else its typed name under an item id minted for it. */
export function newLines(
  lines: readonly NewListLine[],
  listId: string,
): LinesToSend<SentLine> {
  const rows = new Map<string, LocalShoppingListItem>();
  const items = lines.map((line): SentLine => {
    const item = line.itemId
      ? { itemId: line.itemId }
      : typedItemRef(line.name);
    rows.set(
      line.id,
      createLocalShoppingListItem(line.id, {
        shoppingListId: listId,
        itemName: line.name || t('labels.item'),
        quantity: line.quantity,
        quantityInput: line.quantityInput,
        unitLabel: line.unitLabel,
        categoryName: line.categoryName,
        itemId: itemIdOf(item),
        unitId: line.unitId,
        notes: line.notes,
        positionKey: line.positionKey,
        labels: { store: line.preferredStore?.name },
      }),
    );
    return {
      id: line.id,
      item,
      ...lineUnitFields(line.unitId, line.unitLabel),
      ...(line.quantity != null && { quantity: line.quantity }),
      ...(line.notes != null && { notes: line.notes }),
      ...(line.categoryName != null && { categoryName: line.categoryName }),
      ...(line.positionKey != null && { positionKey: line.positionKey }),
      ...detailsOf(line),
      ...(line.source && {
        recipeContext: {
          ...line.source,
          addedContext: AddedContext.FromMealPlan,
        },
      }),
    };
  });
  return { items, rowOf: item => rows.get(item.id) ?? null };
}

/** The create of `list` under `id`, carrying `lines`; a setting it does not carry is left out, never sent null. */
export function newListWrite<TItem extends SentLine>(
  list: NewShoppingList,
  id: string,
  owner: CreateListInputs['owner'],
  lines: LinesToSend<TItem>,
): NewListWrite {
  const sent = lines.items.map(line => ({
    id: line.id,
    input: addedLineInput(line),
    row: lines.rowOf(line),
  }));
  const budgetAmount = list.budget && currencyAmountInputOf(list.budget);
  return {
    variables: {
      input: {
        id,
        name: list.name,
        ...(list.description != null && { description: list.description }),
        ...(list.isDefault != null && { isDefault: list.isDefault }),
        ...(list.homeId != null && { homeId: list.homeId }),
        ...(list.tags != null && { tags: [...list.tags] }),
        ...(budgetAmount && { budgetAmount }),
        ...(list.mealPlanId != null && { mealPlanId: list.mealPlanId }),
        ...(sent.length > 0 && {
          items: sent.map(({ id: lineId, input }) => ({
            ...input,
            id: lineId,
          })),
        }),
      },
    },
    inputs: {
      list: {
        id,
        name: list.name,
        isDefault: list.isDefault,
        homeId: list.homeId,
        description: list.description,
        tags: list.tags,
        budgetAmount,
      },
      owner,
      rows: sent.flatMap(({ row, input }) =>
        row ? [{ ...row, sent: input }] : [],
      ),
      now: new Date().toISOString(),
    },
  };
}
