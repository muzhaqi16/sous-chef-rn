import React, { useState } from 'react';
import {
  usePantryItemSuggestions,
  PANTRY_SUGGESTIONS_LIMIT,
} from '#features/pantry/hooks/usePantryItemSuggestions';
import type { PantryItemSuggestion } from '#features/pantry/domain/suggestions';
import { useAddToPantry } from '#features/pantry/hooks/mutations/useAddToPantry';
import type { StorageLocationOption } from '#features/catalog/hooks/useStorageLocationAutocomplete';
import { useSuggestionDismissal } from '#features/catalog/hooks/useSuggestionDismissal';
import {
  AddItemSheet,
  AddItemSheetContent,
} from '#features/catalog/ui/AddItemSheet/AddItemSheet';
import { useDeferredSheetFetch } from '#features/catalog/ui/AddItemSheet/useDeferredSheetFetch';
import { pantrySheetConfig } from '#features/pantry/components/modals/AddToPantrySheet/pantrySheetConfig';
import { AddDetailsSheet } from './AddDetailsSheet';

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
  // Shared state management
  const shouldFetch = useDeferredSheetFetch({
    open: visible && !!pantryId,
    contextId: pantryId,
    deferFetch: pantrySheetConfig.deferFetch,
  });

  // Fetch pantry item suggestions
  const suggestionsResult = usePantryItemSuggestions({
    pantryId,
    limit: PANTRY_SUGGESTIONS_LIMIT,
    skip: !visible || !shouldFetch,
  });

  const { addFound, addSuggested, readStorageLocations } = useAddToPantry({
    pantryId,
    suggestions: suggestionsResult,
    onItemAdded,
    onRestockNeedsAmount,
  });

  // Dismiss a junk/unwanted suggestion from the PANTRY surface.
  const { dismissSuggestion } = useSuggestionDismissal('PANTRY');

  // Storage locations read on-demand from cache (no active watcher)
  const [storageLocations, setStorageLocations] = useState<
    readonly StorageLocationOption[]
  >([]);

  // The details step's storage picker lists these; the sheet hands it the name.
  const handleAddManually = () => {
    setStorageLocations(readStorageLocations());
  };

  const handleDismissSuggestion = (item: PantryItemSuggestion) => {
    dismissSuggestion({ itemId: item.itemId, name: item.name });
  };

  // Item created from the details form — refresh suggestions and close the
  // whole sheet.
  const handleAddSuccess = () => {
    suggestionsResult.refetch();
    onItemAdded?.();
    onClose();
  };

  return (
    <AddItemSheet visible={visible} contextId={pantryId} onClose={onClose}>
      <AddItemSheetContent
        onClose={onClose}
        config={pantrySheetConfig}
        suggestions={suggestionsResult}
        onQuickAddSearchSuggestion={addFound}
        onQuickAddSuggestion={addSuggested}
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
