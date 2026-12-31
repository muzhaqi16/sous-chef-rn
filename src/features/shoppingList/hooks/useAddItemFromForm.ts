import { useState } from 'react';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import type { ShoppingItemFormData } from '#features/shoppingList/utils/shoppingItemFormConfig';
import { useAddShoppingItem } from './mutations/useAddShoppingItem';
import type { useShoppingListItemForm } from './useShoppingListItemForm';

interface AddItemFromFormOptions {
  listId: string | undefined;
  form: ReturnType<typeof useShoppingListItemForm>;
  /** The item was added; a refusal, already alerted, keeps the form as typed. */
  onAdded: () => void;
}

/** Adds what the add sheet's `form` holds, as the sheet's one-tap add does. */
export function useAddItemFromForm({
  listId,
  form: { buildUnitInput, parseNetWeightInput },
  onAdded,
}: AddItemFromFormOptions) {
  const { t } = useTranslation('shoppingList');
  // Off, the line is added with no price.
  const showPrices = useBudgetAndPricesEnabled();
  const { addItem } = useAddShoppingItem({ listId });
  const [saving, setSaving] = useState(false);

  const add = async (submitted: ShoppingItemFormData) => {
    const netWeight = parseNetWeightInput();
    const unitData = await buildUnitInput();
    const added = await addItem({
      itemName: submitted.itemName,
      quantityInput: submitted.quantityInput,
      unitName: submitted.unit || undefined,
      unitId: unitData.unit?.id ?? undefined,
      notes: submitted.notes || undefined,
      category: submitted.category || undefined,
      estimatedPrice: (showPrices && submitted.estimatedPrice) || undefined,
      brandName: submitted.brand.trim() || undefined,
      brandId: submitted.brandId ?? undefined,
      // The add sends a weight only with its unit, and the schema refuses
      // either without the other.
      netWeight,
      netWeightUnitId: submitted.netWeightUnitId ?? undefined,
      priority: submitted.priority,
      preferredStoreId: submitted.storeId ?? undefined,
      preferredStoreName: submitted.storeName || undefined,
    });
    if (added) onAdded();
  };

  /** Takes the submitted values: the form's own are the last render's. */
  const save = (submitted: ShoppingItemFormData) => {
    void executeWithLoadingState(
      () => add(submitted),
      setSaving,
      () => alertService.alert(t('labels.error'), t('errors.addItemFailed')),
    );
  };

  return { save, saving, showPrices };
}
