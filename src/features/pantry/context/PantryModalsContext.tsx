import React, { useState, type ReactNode } from 'react';
import { createActionsContext } from '#hooks/utils/createActionsContext';
import type { StorageType } from '#entities/storageLocation/domain/storageLocation';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { usePantryItemActions } from '#features/pantry/hooks/usePantryItemActions';
import { ConsumePantryItemModal } from '#features/pantry/components/modals/ConsumePantryItemModal';
import { RecordWastePantryItemModal } from '#features/pantry/components/modals/RecordWastePantryItemModal';
import { RestockPantryItemModal } from '#features/pantry/components/modals/RestockPantryItemModal';
import { AddToPantrySheet } from '#features/pantry/components/modals/AddToPantrySheet/AddToPantrySheet';
import { AddStorageLocationSheet } from '#features/catalog/ui/AddStorageLocationSheet/AddStorageLocationSheet';

/**
 * Stable references only. Modal/sheet visibility stays out of the context — it is
 * consumed solely by the modals rendered inside the provider, so opening one does
 * not re-render the pantry tree.
 */
interface PantryModalsActions {
  handleConsumeItem: (itemId: string) => void;
  handleWasteItem: (itemId: string) => void;
  handleRestockItem: (itemId: string) => void;
  handleEditItem: (itemId: string) => void;
  handleDeleteItem: (itemId: string) => Promise<void>;
  /** Opens the add sheet on its search. */
  openAddSheet: () => void;
  /** Opens the add sheet on its details form, for "Add manually". */
  openAddManually: () => void;
  setAddLocationSheetVisible: (visible: boolean) => void;
}

const { Provider: PantryModalsActionsProvider, useActions: usePantryModals } =
  createActionsContext<PantryModalsActions>('PantryModalsContext');

export { usePantryModals };

interface PantryModalsProviderProps {
  children: ReactNode;
  pantryId: string | undefined;
  removeItem: (id: string) => Promise<void>;
  navigateTo: { pantryItem: (params: { itemId: string }) => void };
  createLocation: (input: {
    name: string;
    type: StorageType;
  }) => Promise<unknown>;
  creatingLocation: boolean;
  /** Called when the add sheet closes after items were added. */
  onScrollToTop?: () => void;
  searchQuery?: string;
  onSearchQueryClear?: () => void;
}

export function PantryModalsProvider({
  children,
  pantryId,
  removeItem,
  navigateTo,
  createLocation,
  creatingLocation,
  onScrollToTop,
  searchQuery,
  onSearchQueryClear,
}: PantryModalsProviderProps) {
  const [addSheetVisible, setAddSheetVisible] = useState(false);
  const [addSheetStart, setAddSheetStart] = useState<'search' | 'details'>(
    'search',
  );
  const openAddSheetOn = (startStep: 'search' | 'details') => {
    setAddSheetStart(startStep);
    setAddSheetVisible(true);
  };
  const [addLocationSheetVisible, setAddLocationSheetVisible] = useState(false);

  // The compact use sheet ships with the stock check.
  const compactUse = useFeatureFlag('pantryTrackingFoundation');
  const [itemsAdded, setItemsAdded] = useState(false);

  // Force-close pantry-bound sheets when pantryId vanishes. Adjusting state
  // during render closes them in the same commit as the pantryId loss.
  const [prevPantryId, setPrevPantryId] = useState(pantryId);
  if (prevPantryId !== pantryId) {
    setPrevPantryId(pantryId);
    if (prevPantryId && !pantryId) {
      setAddSheetVisible(false);
      setAddLocationSheetVisible(false);
      setItemsAdded(false);
    }
  }

  const {
    consumeModal,
    wasteModal,
    restockModal,
    handleConfirmConsume,
    handleConfirmWaste,
    handleConfirmRestock,
    handleConsumeItem,
    handleWasteItem,
    handleRestockItem,
    openRestockAsking,
    handleEditItem,
    handleDeleteItem,
  } = usePantryItemActions({
    pantryId,
    removeItem,
    navigateTo,
  });

  const actions: PantryModalsActions = {
    handleConsumeItem,
    handleWasteItem,
    handleRestockItem,
    handleEditItem,
    handleDeleteItem,
    openAddSheet: () => openAddSheetOn('search'),
    openAddManually: () => openAddSheetOn('details'),
    setAddLocationSheetVisible,
  };

  const handleItemAdded = () => {
    setItemsAdded(true);
    onSearchQueryClear?.();
  };

  const handleAddSheetClose = () => {
    const shouldScroll = itemsAdded;
    setItemsAdded(false);
    setAddSheetVisible(false);
    if (shouldScroll && onScrollToTop) {
      onScrollToTop();
    }
  };

  // The add sheet gives way to the restock form when a + needs an amount.
  const handleRestockNeedsAmount = (itemId: string, reason: string) => {
    if (!openRestockAsking(itemId, reason)) return false;
    handleAddSheetClose();
    return true;
  };

  return (
    <PantryModalsActionsProvider actions={actions}>
      {children}

      {!!consumeModal.visible && (
        <ConsumePantryItemModal
          compact={compactUse}
          visible={consumeModal.visible}
          pantryItemId={consumeModal.itemId}
          onClose={consumeModal.close}
          onConfirm={handleConfirmConsume}
        />
      )}

      {!!wasteModal.visible && (
        <RecordWastePantryItemModal
          visible={wasteModal.visible}
          pantryItemId={wasteModal.itemId}
          onClose={wasteModal.close}
          onConfirm={handleConfirmWaste}
        />
      )}

      {!!restockModal.visible && (
        <RestockPantryItemModal
          visible={restockModal.visible}
          pantryItemId={restockModal.itemId}
          reason={restockModal.reason}
          onClose={restockModal.close}
          onConfirm={handleConfirmRestock}
        />
      )}

      {!!addSheetVisible && (
        <AddToPantrySheet
          visible={addSheetVisible}
          startStep={addSheetStart}
          pantryId={pantryId}
          onClose={handleAddSheetClose}
          onItemAdded={handleItemAdded}
          onRestockNeedsAmount={handleRestockNeedsAmount}
          initialSearchQuery={searchQuery}
        />
      )}

      {!!addLocationSheetVisible && (
        <AddStorageLocationSheet
          visible={addLocationSheetVisible}
          onClose={() => setAddLocationSheetVisible(false)}
          onCreateLocation={createLocation}
          creating={creatingLocation}
        />
      )}
    </PantryModalsActionsProvider>
  );
}
