import type { ApolloCache } from '@apollo/client';
import { useApolloClient } from '@apollo/client/react';
import { useListLine } from '#features/shoppingList/offline/useListLine';
import { retryRowRead } from '#features/shoppingList/offline/useRowListReads';
import type {
  ShoppingListItem,
  UpdateShoppingListItemInput,
} from '#graphql/generated/schemaTypes';
import { localBrand } from '#entities/brand/localBrand';
import { localUnit } from '#entities/unit/localUnit';
import { appliedPayload } from '#utils/errors/mutationPayload';
import { parseStoredQuantityText } from '#utils/formatQuantity';
import type {
  ShoppingRowFields,
  ShoppingRowLine,
} from '#entities/shoppingList/createShoppingListRow';
import { useAddShoppingRows } from '#features/shoppingList/hooks/useAddShoppingRows';
import { useDataState } from '#hooks/app/useDataState';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { useTranslation } from '#i18n';
import { useEditLineFields } from '#features/shoppingList/offline/listWrites';

/** What an edit changes; the line's id and version go with it as it is sent. */
type LineEdit = Omit<UpdateShoppingListItemInput, 'id' | 'version'>;

type LocalItemFields = Partial<
  Pick<
    ShoppingListItem,
    | 'itemName'
    | 'notes'
    | 'category'
    | 'priority'
    | 'sortOrder'
    | 'quantity'
    | 'quantityInput'
    | 'unitName'
    | 'netWeight'
  >
> &
  Readonly<Record<string, unknown>>;

/** What an edit's fields show, where its input carries only an id. */
export interface ShownLabels {
  brand: string;
  store: string;
  netWeightUnit: string;
}

function localUnitFields(
  cache: ApolloCache,
  { unit, unitLabel }: LineEdit,
): LocalItemFields {
  if (unit === undefined) return {};
  const unitId = unit?.id ?? null;
  return {
    unitName: unitLabel ?? null,
    unit: unitId ? localUnit(cache, unitId, unitLabel ?? '') : null,
  };
}

function localNetWeightFields(
  cache: ApolloCache,
  { netWeight }: LineEdit,
  label: string,
): LocalItemFields {
  if (!netWeight) return {};
  const { netWeightUnitId } = netWeight;
  if (netWeight.netWeight == null) {
    return { netWeight: null, netWeightUnit: null };
  }
  return {
    netWeight: netWeight.netWeight,
    ...(netWeightUnitId && {
      netWeightUnit: localUnit(cache, netWeightUnitId, label),
    }),
  };
}

function localBrandFields(
  cache: ApolloCache,
  { brand }: LineEdit,
  label: string,
): LocalItemFields {
  if (brand === undefined) return {};
  return { brand: brand ? localBrand(cache, brand.id, label) : null };
}

/**
 * The edited fields a cached `ShoppingListItem` holds, in the row's own shape.
 * `quantity`, `amount` and the rest the server derives wait for its answer.
 */
function localItemFields(
  cache: ApolloCache,
  input: LineEdit,
  labels: ShownLabels,
): LocalItemFields {
  const quantity: unknown = input.quantity;
  const storeId = input.storePrefs?.preferredStoreId;
  // The input carries API text, so "1.250" is one and a quarter on any device.
  const parsed =
    typeof quantity === 'string' ? parseStoredQuantityText(quantity) : null;
  return {
    ...(input.itemName !== undefined && { itemName: input.itemName }),
    ...(input.notes !== undefined && { notes: input.notes }),
    ...(input.category !== undefined && { category: input.category }),
    ...(input.priority != null && { priority: input.priority }),
    ...(input.sortOrder != null && { sortOrder: input.sortOrder }),
    ...(typeof quantity === 'string' && {
      quantityInput: quantity,
      ...(parsed !== null && { quantity: parsed }),
    }),
    ...(typeof quantity === 'number' && {
      quantity,
      quantityInput: String(quantity),
    }),
    ...(input.pricing?.estimatedPrice !== undefined && {
      priceEstimate: {
        __typename: 'PriceEstimate',
        estimated: input.pricing.estimatedPrice && {
          __typename: 'CurrencyAmount',
          ...input.pricing.estimatedPrice,
        },
      },
    }),
    ...(storeId !== undefined && {
      storeInfo: {
        __typename: 'ShoppingListItemStoreInfo',
        preferredStore: storeId
          ? { __typename: 'Store', id: storeId, name: labels.store }
          : null,
      },
    }),
    ...localBrandFields(cache, input, labels.brand),
    ...localUnitFields(cache, input),
    ...localNetWeightFields(cache, input, labels.netWeightUnit),
  };
}

/**
 * The item an edit form loads, and its two writes. The create caches the row
 * before firing and leaves it, so it shows at once and survives an offline
 * queue. Each resolves `true` unless refused, the refusal already alerted.
 */
export function useShoppingListItemWrites(
  listId: string,
  itemId: string | undefined,
) {
  const client = useApolloClient();
  const { t } = useTranslation();

  // The line's row is whole: it opens offline with no read, and an edit made
  // elsewhere flows back in.
  const itemData = useListLine(itemId ?? null);
  const itemState = useDataState({
    loading: false,
    hasResult: itemData !== null,
    isEmpty: false,
  });

  const { addRow } = useAddShoppingRows();

  const editLine = useEditLineFields();

  const createItem = async (row: ShoppingRowFields, line: ShoppingRowLine) => {
    const created = await addRow({
      listId,
      row,
      line,
      fallback: t('shoppingListScreens.serverNotUpdated', {
        action: t('shoppingListScreens.added'),
      }),
    });
    if (created.failure) {
      alertService.alert(created.failure.title, created.failure.body);
      return false;
    }
    const [result] = appliedPayload(created.data)?.results ?? [];
    if (result?.packageSizeCleared) {
      toastService.info(t('shoppingListScreens.packageSizeCleared'));
    }
    return created.outcome === 'kept';
  };

  // A refusal naming a field gets that field's copy: this mutation carries
  // brand, net weight, unit and storage in one call.
  const updateItem = (
    lineId: string,
    input: LineEdit,
    labels: ShownLabels,
    onConflictRefresh: () => void,
  ): Promise<boolean> =>
    editLine(
      lineId,
      {
        input,
        inputs: { fields: localItemFields(client.cache, input, labels) },
      },
      onConflictRefresh,
    );

  return {
    itemData,
    itemState,
    retryItem: retryRowRead,
    createItem,
    updateItem,
  };
}
