import React, { useState, useRef } from 'react';
import { useTranslation } from '#i18n';
import {
  usePantryItemSuggestions,
  PANTRY_SUGGESTIONS_LIMIT,
} from '#features/pantry/hooks/usePantryItemSuggestions';
import type { PantryItemSuggestion } from '#features/pantry/domain/suggestions';
import { useAddToPantry } from '#features/pantry/hooks/mutations/useAddToPantry';
import { toastService } from '#services/toastService';
import type { StorageLocationOption } from '#features/catalog/hooks/useStorageLocationAutocomplete';
import { useSuggestionDismissal } from '#features/catalog/hooks/useSuggestionDismissal';
import {
  AddItemSheet,
  AddItemSheetContent,
} from '#features/catalog/ui/AddItemSheet/AddItemSheet';
import { useDeferredSheetFetch } from '#features/catalog/ui/AddItemSheet/useDeferredSheetFetch';
import type { AddItemSheetContentProps } from '#features/catalog/ui/AddItemSheet/types';
import { pantrySheetConfig } from '#features/pantry/components/modals/AddToPantrySheet/pantrySheetConfig';
import { AddDetailsSheet } from './AddDetailsSheet';

/** The stack a low-stock or expiring row names; an Add Again row's is removed. */
const heldStackOf = (row: PantryItemSuggestion) =>
  row.source === 'LOW_STOCK' || row.source === 'EXPIRING_SOON'
    ? row.pantryItemId
    : null;

/** An item the catalog search suggests, as the sheet hands it over. */
type SearchSuggestion = Parameters<
  AddItemSheetContentProps<PantryItemSuggestion>['onQuickAddSearchSuggestion']
>[0];

interface AddToPantrySheetProps {
  visible: boolean;
  /** `details` opens on the form, for the + menu's "Add manually". */
  startStep?: 'search' | 'details';
  pantryId: string | undefined;
  onClose: () => void;
  onItemAdded?: () => void;
  /**
   * A restock the server could not size: asks for the amount elsewhere, and
   * says whether it could.
   */
  onRestockNeedsAmount?: (pantryItemId: string, reason: string) => boolean;
  initialSearchQuery?: string;
}

export const AddToPantrySheet: React.FC<AddToPantrySheetProps> = ({
  visible,
  startStep,
  pantryId,
  onClose,
  onItemAdded,
  onRestockNeedsAmount,
  initialSearchQuery = '',
}) => {
  const { t } = useTranslation('pantry');

  // Shared state management
  const shouldFetch = useDeferredSheetFetch({
    open: visible && !!pantryId,
    contextId: pantryId,
    deferFetch: pantrySheetConfig.deferFetch,
  });

  // Every cache write and mutation this sheet performs. What stays here is the
  // toast and the in-flight set.
  const { addItem, restockItem, readStorageLocations, findCachedDuplicate } =
    useAddToPantry({ pantryId });

  // Fetch pantry item suggestions
  const suggestionsResult = usePantryItemSuggestions({
    pantryId,
    limit: PANTRY_SUGGESTIONS_LIMIT,
    skip: !visible || !shouldFetch,
  });

  // Dismiss a junk/unwanted suggestion from the PANTRY surface.
  const { dismissSuggestion } = useSuggestionDismissal('PANTRY');

  // Storage locations read on-demand from cache (no active watcher)
  const [storageLocations, setStorageLocations] = useState<
    readonly StorageLocationOption[]
  >([]);

  // Track items currently being added to prevent duplicate rapid-fire mutations
  const pendingItemIds = useRef(new Set<string>());

  // The details step's storage picker lists these; the sheet hands it the name.
  const handleAddManually = () => {
    setStorageLocations(readStorageLocations());
  };

  /**
   * Restock the row this pantry already stocks instead of creating a second
   * one. The toast waits for the outcome, which a queued restock reaches at
   * once: packages the server cannot size open a form, not a success.
   */
  const runRestock = async (
    pantryItemId: string,
    item: { id: string; name: string },
  ) => {
    const outcome = await restockItem(pantryItemId, item);
    if (outcome.status === 'rejected') {
      const { sizeRefusal } = outcome;
      if (sizeRefusal && onRestockNeedsAmount?.(pantryItemId, sizeRefusal)) {
        return;
      }
      suggestionsResult.putBack(item.id);
      toastService.error(sizeRefusal ?? t('addToPantry.restockFailed'));
      return;
    }
    suggestionsResult.settle(item.id);
    toastService.success(t('addToPantry.restocked', { name: item.name }));
    onItemAdded?.();
  };

  // Quick add from an autocomplete search suggestion. On a duplicate the row is
  // restocked by 1 instead.
  const handleQuickAddSearchSuggestion = async (item: SearchSuggestion) => {
    if (!pantryId || pendingItemIds.current.has(item.id)) return;
    pendingItemIds.current.add(item.id);
    // Off the suggestion lists at once; a refusal puts back exactly this.
    suggestionsResult.takeOut(item.id);

    // Offline-first: the pantry answers "do I already stock this?" itself. The
    // server would refuse the create anyway, and offline it never gets asked —
    // so route to the restock now rather than queueing a doomed create.
    const cachedDuplicate = findCachedDuplicate(item.id, item.defaultUnit?.id);
    if (cachedDuplicate) {
      await runRestock(cachedDuplicate.existingPantryItemId, item);
      pendingItemIds.current.delete(item.id);
      return;
    }

    toastService.success(
      t(pantrySheetConfig.quickAdd.toastMessageKey, { name: item.name }),
    );

    // A stack the local check could not see (a windowed list, a collaborator's
    // add) is joined by the server: the add is forced.
    const outcome = await addItem(item.id, item.name, item.defaultUnit?.id);
    pendingItemIds.current.delete(item.id);
    if (outcome.status === 'rejected') {
      // The success toast has already fired; correct it.
      suggestionsResult.putBack(item.id);
      toastService.error(t('errors.addItemFailedRetry'));
      return;
    }
    suggestionsResult.settle(item.id);
    onItemAdded?.();
  };

  // Quick add from a pantry suggestion tile, which leaves the list at once and
  // animates out as it unmounts.
  const handleQuickAddSuggestion = async (pantryItem: PantryItemSuggestion) => {
    if (!pantryId || pendingItemIds.current.has(pantryItem.itemId)) return;
    pendingItemIds.current.add(pantryItem.itemId);
    suggestionsResult.takeOut(pantryItem.itemId);
    const catalogItem = { id: pantryItem.itemId, name: pantryItem.name };

    // Same local-first check as the search handler above.
    const cachedDuplicate = findCachedDuplicate(
      pantryItem.itemId,
      pantryItem.defaultUnitId,
    );
    if (cachedDuplicate) {
      await runRestock(cachedDuplicate.existingPantryItemId, catalogItem);
      pendingItemIds.current.delete(pantryItem.itemId);
      return;
    }

    // Past the loaded window the cache cannot see the stack, but the suggestion
    // names it: restocking it moves that row at once, offline too, where a
    // forced add would show a second row until the server joined them.
    const heldStackId = heldStackOf(pantryItem);
    if (heldStackId) {
      await runRestock(heldStackId, catalogItem);
      pendingItemIds.current.delete(pantryItem.itemId);
      return;
    }

    toastService.success(
      t(pantrySheetConfig.quickAdd.toastMessageKey, { name: pantryItem.name }),
    );

    const outcome = await addItem(
      pantryItem.itemId,
      pantryItem.name,
      pantryItem.defaultUnitId,
    );
    pendingItemIds.current.delete(pantryItem.itemId);
    if (outcome.status === 'rejected') {
      // Put the tile back and correct the toast that already fired.
      suggestionsResult.putBack(pantryItem.itemId);
      toastService.error(t('errors.addItemFailed'));
      return;
    }
    suggestionsResult.settle(pantryItem.itemId);
    onItemAdded?.();
  };

  const handleDismissSuggestion = (item: PantryItemSuggestion) => {
    dismissSuggestion({ itemId: item.itemId, name: item.name });
  };

  // Item created from the details form — refresh suggestions and close the
  // whole sheet.
  const handleAddSuccess = () => {
    suggestionsResult.refetch();
    toastService.success(t('addToPantry.itemAdded'));
    onItemAdded?.();
    onClose();
  };

  return (
    <AddItemSheet visible={visible} contextId={pantryId} onClose={onClose}>
      <AddItemSheetContent
        onClose={onClose}
        config={pantrySheetConfig}
        suggestions={suggestionsResult}
        onQuickAddSearchSuggestion={handleQuickAddSearchSuggestion}
        onQuickAddSuggestion={handleQuickAddSuggestion}
        onDismissSuggestion={handleDismissSuggestion}
        onAddManually={handleAddManually}
        startStep={startStep}
        initialSearchQuery={initialSearchQuery}
        renderDetails={({ goBack, leading, itemName }) => (
          <AddDetailsSheet
            pantryId={pantryId}
            prefilledItemName={itemName}
            storageLocations={storageLocations}
            leading={leading}
            onClose={goBack}
            onSuccess={handleAddSuccess}
          />
        )}
      />
    </AddItemSheet>
  );
};
