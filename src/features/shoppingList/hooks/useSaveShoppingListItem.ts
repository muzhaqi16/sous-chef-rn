import { useEffect, useRef, useState } from 'react';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { usePreferredCurrency } from '#hooks/settings/useMoney';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import {
  normalizeNumericTextForApi,
  parseDecimalInput,
} from '#utils/parseDecimalInput';
import { refByIdOrName, typedItemRef } from '#utils/refInput';
import type { ShoppingItemFormData } from '#features/shoppingList/utils/shoppingItemFormConfig';
import { useListCurrency } from './useListCurrency';
import type { useShoppingListItemForm } from './useShoppingListItemForm';
import { useShoppingListItemWrites } from './useShoppingListItemWrites';

interface SaveShoppingListItemOptions {
  listId: string;
  /** The line edited; none adds one. */
  itemId: string | undefined;
  form: ReturnType<typeof useShoppingListItemForm>;
  /** The form is done with: saved, unchanged, or replaced by a newer line. */
  onDone: () => void;
}

/** Opens a line in `form`, and saves what the form holds: an edit or an add. */
export function useSaveShoppingListItem({
  listId,
  itemId,
  form,
  onDone,
}: SaveShoppingListItemOptions) {
  const { t } = useTranslation('shoppingList');
  // Off, the line is added and edited with no price.
  const showPrices = useBudgetAndPricesEnabled();
  // A line's estimate is in its list's currency.
  const listCurrency = useListCurrency(listId);
  const preferredCurrency = usePreferredCurrency();
  const currency = listCurrency ?? preferredCurrency;
  const [saving, setSaving] = useState(false);
  const {
    setFromItem,
    buildUnitInput,
    buildDirtyInput,
    parseNetWeightInput,
    parseQuantityInput,
  } = form;

  const { itemData, itemState, retryItem, createItem, updateItem } =
    useShoppingListItemWrites(listId, itemId);

  // Seeded once per item: the save's own cache write and a refusal's refetch
  // both re-deliver `itemData`, and re-seeding would drop what the user typed.
  const seededItemIdRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!itemData) return;
    if (seededItemIdRef.current === itemData.id) return;
    seededItemIdRef.current = itemData.id;
    setFromItem(itemData);
  }, [itemData, setFromItem]);

  const saveEdit = async (lineId: string, submitted: ShoppingItemFormData) => {
    const input = await buildDirtyInput(currency);
    if (Object.keys(input).length === 0) {
      onDone();
      return;
    }
    // A version conflict offers Refresh: leaving lets the list refetch.
    const updated = await updateItem(
      lineId,
      input,
      { brand: submitted.brand, store: submitted.storeName },
      onDone,
    );
    if (updated) onDone();
  };

  const saveNew = async (submitted: ShoppingItemFormData) => {
    const unitData = await buildUnitInput();
    const netWeightValue = parseNetWeightInput();
    const brandName = submitted.brand.trim();
    // API text: a comma device's "2,2" is refused as sent.
    const apiQuantityText = normalizeNumericTextForApi(submitted.quantityInput);

    const created = await createItem(
      {
        itemName: submitted.itemName,
        quantity: parseQuantityInput() ?? 1,
        quantityInput: apiQuantityText,
        unitLabel: submitted.unit || null,
        categoryName: submitted.category || null,
        unitId: unitData.unit?.id ?? undefined,
        labels: { brand: brandName, store: submitted.storeName },
      },
      {
        item: typedItemRef(submitted.itemName),
        // FlexibleQuantity text: "1/3", "1 1/4", "0.5".
        quantity: apiQuantityText,
        ...unitData,
        notes: submitted.notes,
        categoryName: submitted.category,
        ...(showPrices &&
          submitted.estimatedPrice && {
            pricing: {
              estimatedPrice: {
                amount: parseDecimalInput(submitted.estimatedPrice),
                currencyCode: currency,
              },
            },
          }),
        // Always sent (0/1/2) so "low" persists, and so an edit can lower
        // priority back to it.
        priority: submitted.priority,
        ...(submitted.storeId && {
          storePrefs: { preferredStoreId: submitted.storeId },
        }),
        brand: refByIdOrName(submitted.brandId, brandName),
        // Both or neither: the schema refuses a weight without a resolved
        // unit id, so reaching here with one and not the other cannot happen.
        ...(netWeightValue !== undefined &&
          submitted.netWeightUnitId && {
            netWeight: {
              netWeight: netWeightValue,
              netWeightUnitId: submitted.netWeightUnitId,
            },
          }),
      },
    );
    // A refused create is reverted and alerted by the hook; a created or
    // queued one is in the cache, so the form can close.
    if (created) onDone();
  };

  /** Takes the submitted values: the form's own are the last render's. */
  const save = (submitted: ShoppingItemFormData) => {
    void executeWithLoadingState(
      () => (itemId ? saveEdit(itemId, submitted) : saveNew(submitted)),
      setSaving,
      () => {
        alertService.alert(
          t('labels.error'),
          t('shoppingListScreens.failedToUpdateAdd', {
            action: itemId
              ? t('shoppingListScreens.actionUpdate')
              : t('shoppingListScreens.actionAdd'),
          }),
        );
      },
    );
  };

  return { save, saving, showPrices, itemState, retryItem };
}
