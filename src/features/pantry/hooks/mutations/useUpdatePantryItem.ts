/**
 * Updates the non-quantity fields the form dirtied. Local-first: they show until
 * the server answers, and a queued update replays as itself at the version it
 * holds.
 */

import { PANTRY_ITEM_TABLE } from '#entities/pantryItem/pantryRows.generated';
import { readRowFragment } from '#replica/useRowFragment';
import { useApolloClient } from '@apollo/client/react';
import {
  UseUpdatePantryItem_RowFragmentDoc,
  type UseUpdatePantryItem_PantryItemFragment,
} from './useUpdatePantryItem.generated';
import { alertService } from '#services/alertService';
import type { StorageType } from '#graphql/generated/schemaTypes';
import { localBrand } from '#entities/brand/localBrand';
import { localStorageLocation } from '#entities/storageLocation/localStorageLocation';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { useTranslation } from '#i18n';
import { buildDirtyUpdateInput } from './utils';
import type { DirtyFieldFlags, FormDataInput } from './types';
import { parseDecimalInput } from '#utils/parseDecimalInput';
import { logger } from '#utils/environment';
import { toDateKey, todayKey } from '#utils/dateUtils';
import { updatePantryItemWrite } from '#features/pantry/offline/localWrites';

interface UseUpdatePantryItemOptions {
  refetch?: () => void;
}

interface UpdatePantryItemFieldsParams {
  itemId: string;
  input: FormDataInput;
  dirtyFields: DirtyFieldFlags;
  selectedLocationId: string | null;
  selectedBrandId: string | null;
  selectedStorageLocation?: {
    id: string;
    name: string;
    type: StorageType;
  } | null;
}

export function useUpdatePantryItem({ refetch }: UseUpdatePantryItemOptions) {
  const { t } = useTranslation();
  const client = useApolloClient();

  const update = useLocalWrite(updatePantryItemWrite, {
    fallback: t('errors.updateItemFailed'),
    onConflictRefresh: refetch,
  });

  /** The stack as the device holds it; null, with an alert, when it holds none. */
  const readRow = (itemId: string) => {
    const row = readRowFragment(client.cache, PANTRY_ITEM_TABLE, {
      fragment: UseUpdatePantryItem_RowFragmentDoc,
      fragmentName: 'useUpdatePantryItem_row',
      id: itemId,
    });
    if (!row) {
      logger.warn('Item not found, cannot update:', itemId);
      alertService.alert(t('labels.error'), t('itemForm.updateFailed'));
    }
    return row;
  };

  /**
   * Updates the dirtied non-quantity fields. Resolves once the write settles —
   * at once when it is queued — and false on a refusal, which has been alerted.
   */
  const updatePantryItemFields = async ({
    itemId,
    input,
    dirtyFields,
    selectedLocationId,
    selectedBrandId,
    selectedStorageLocation,
  }: UpdatePantryItemFieldsParams): Promise<boolean> => {
    // Build input for dirty fields only
    const updateInput = buildDirtyUpdateInput(
      input,
      dirtyFields,
      selectedLocationId,
      selectedBrandId,
    );

    // Only fire mutation if there are changes
    if (Object.keys(updateInput).length === 0) return true;

    const currentItem = readRow(itemId);
    if (!currentItem) return false;

    // Build optimistic update from form data (PantryItem-shaped, not mutation-input-shaped)
    const optimisticUpdate: Partial<UseUpdatePantryItem_PantryItemFragment> = {
      updatedAt: new Date().toISOString(),
    };
    if (dirtyFields.itemName) optimisticUpdate.itemName = input.itemName;
    if (dirtyFields.storageState)
      optimisticUpdate.storageState = input.storageState;
    if (dirtyFields.condition && input.condition)
      optimisticUpdate.condition = input.condition;
    if (dirtyFields.expirationDate) {
      optimisticUpdate.expiresOn = input.expirationDate
        ? toDateKey(input.expirationDate)
        : null;
    }
    if (dirtyFields.tags) optimisticUpdate.tags = input.tags ?? [];
    if (dirtyFields.minQuantity) {
      optimisticUpdate.minQuantity = input.minQuantity
        ? parseDecimalInput(input.minQuantity)
        : null;
    }
    if (dirtyFields.restockQuantity) {
      optimisticUpdate.restockQuantity = input.restockQuantity
        ? parseDecimalInput(input.restockQuantity)
        : null;
    }
    // A size in another unit re-expresses every batch, which only the server
    // can do; its answer is the first figure shown.
    const sizeUnitId = updateInput.netWeight?.netWeightUnitId;
    if (
      dirtyFields.netWeight &&
      (!sizeUnitId || sizeUnitId === currentItem.netWeightUnit?.id)
    ) {
      optimisticUpdate.netWeight = input.netWeight
        ? parseDecimalInput(input.netWeight)
        : null;
    }
    if (dirtyFields.location) {
      // A typed name shows under an id of its own until the server finds or
      // creates the location.
      const typedLocation = input.location.trim();
      optimisticUpdate.storageLocation =
        selectedStorageLocation || typedLocation
          ? localStorageLocation(
              client.cache,
              selectedStorageLocation,
              typedLocation,
            )
          : null;
    }
    if (dirtyFields.notes) optimisticUpdate.storageNotes = input.notes;
    if (dirtyFields.brand) {
      const typedBrand = input.brand?.trim();
      optimisticUpdate.brand = typedBrand
        ? localBrand(client.cache, selectedBrandId, typedBrand)
        : null;
    }

    // A refusal naming `field: "unit"` (a unit change while the item has
    // batches) reads as the localized `errors.field.unit` copy.
    const settled = await update.send(
      {
        input: { ...updateInput, id: itemId, version: currentItem.version },
        today: todayKey(),
      },
      {
        entity: { __typename: 'PantryItem', id: itemId },
        fields: optimisticUpdate,
      },
    );

    return settled.status !== 'failed';
  };

  /**
   * Stops tracking the stack's date: the edit form's cleared date, which takes
   * it off the stack and every active package.
   */
  const clearExpiryDate = async (itemId: string): Promise<boolean> => {
    const currentItem = readRow(itemId);
    if (!currentItem) return false;
    const settled = await update.send(
      {
        input: { id: itemId, version: currentItem.version, expiresOn: null },
        today: todayKey(),
      },
      {
        entity: { __typename: 'PantryItem', id: itemId },
        fields: { expiresOn: null, updatedAt: new Date().toISOString() },
      },
    );
    return settled.status !== 'failed';
  };

  return { updatePantryItemFields, clearExpiryDate };
}
