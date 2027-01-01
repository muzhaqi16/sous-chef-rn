import { DataStateView } from '#components/organisms/DataStateView';
import React, { createContext, useContext, type ReactNode } from 'react';
import { createActionsContext } from '#hooks/utils/createActionsContext';
import type { SheetLine } from '#entities/shoppingList/domain/listLine';
import { MoveToPantryModal } from '#features/shoppingList/components/moveToPantry/MoveToPantryModal';
import { AddToShoppingListSheet } from '#features/shoppingList/components/AddToShoppingListSheet/AddToShoppingListSheet';
import { QuantityEditSheet } from '#features/shoppingList/components/QuantityEditSheet/QuantityEditSheet';
import { PurchaseAmountSheet } from '#features/shoppingList/ui/PurchaseAmountSheet';
import { AislePickerSheet } from '#features/shoppingList/components/AislePickerSheet';
import { useAddItemSheet } from '#features/shoppingList/hooks/useAddItemSheet';
import { useQuantityEditModal } from '#features/shoppingList/hooks/useQuantityEditModal';
import { usePurchaseAmountModal } from '#features/shoppingList/hooks/usePurchaseAmountModal';
import type { PurchaseAmounts } from '#entities/shoppingList/domain/purchase';
import { useMoveToPantryModal } from '#features/shoppingList/hooks/useMoveToPantryModal';
import { useMoveToAisleModal } from '#features/shoppingList/hooks/useMoveToAisleModal';
import {
  useListAsksPrice,
  useListTracksPrices,
} from '#features/shoppingList/hooks/useListAsksPrice';
import { useListCurrency } from '#features/shoppingList/hooks/useListCurrency';
import { useShoppedStore } from '#features/shoppingList/hooks/useShoppedStore';
import { useStoreCorrection } from '#features/shoppingList/hooks/useStoreCorrection';
import { useRestoreRefusal } from '#features/shoppingList/hooks/useAddRefusal';
import { useShoppingListDetails } from '#features/shoppingList/hooks/useShoppingListDetails';
import { useShoppingListPermissions } from '#features/shoppingList/hooks/useShoppingListPermissions';
import { useUserId } from '#store/useAppStore';

/**
 * The sheets open from all over the screen and are read back in one place, so
 * two contexts: stable commands, and the one boolean that place needs; a single
 * value would change identity for every tab scene whenever a sheet opened.
 */
interface ShoppingListModalActions {
  openAddItemSheet: () => void;
  /** Opens the add sheet on its details form, for "Add manually". */
  openAddItemManually: () => void;
  openQuantityEdit: (itemId: string) => void;
  openPurchaseAmount: (itemId: string) => void;
  openMoveToPantry: (itemId: string) => void;
  openMoveToAisle: (itemId: string) => void;
}

const {
  Provider: ShoppingListModalActionsProvider,
  useActions: useShoppingListModalActions,
} = createActionsContext<ShoppingListModalActions>('ShoppingListModalsContext');

export { useShoppingListModalActions };

const AnySheetVisibleContext = createContext(false);

/** True while any of the sheets is on screen. */
export function useAnyShoppingListSheetVisible(): boolean {
  return useContext(AnySheetVisibleContext);
}

interface ShoppingListModalsProviderProps {
  children: ReactNode;
  currentListId: string | undefined;
  items: readonly SheetLine[];
  /** Owned by `usePurchaseListLine`, threaded down via the screen facade. */
  recordPurchase: (
    itemId: string,
    amounts: PurchaseAmounts,
  ) => Promise<boolean>;
  searchQuery: string;
  onSearchQueryClear: () => void;
}

/** Owns every shopping-list modal's state, and renders the modals itself. */
export function ShoppingListModalsProvider({
  children,
  currentListId,
  items,
  recordPurchase,
  searchQuery,
  onSearchQueryClear,
}: ShoppingListModalsProviderProps) {
  const addItemSheet = useAddItemSheet({ currentListId });

  const quantityEdit = useQuantityEditModal();

  const asksPrice = useListAsksPrice(currentListId);
  // Long-press takes a price with prices off, so prices can be gathered.
  const tracksPrices = useListTracksPrices(currentListId);
  const listCurrency = useListCurrency(currentListId);
  const shopped = useShoppedStore(currentListId);
  const purchaseAmount = usePurchaseAmountModal({
    items,
    recordPurchase,
  });

  const storeCorrection = useStoreCorrection(currentListId, {
    puttingAway: true,
  });
  const { shoppingList } = useShoppingListDetails(currentListId);
  const staysOnListReason = useRestoreRefusal(
    useShoppingListPermissions(shoppingList, useUserId()),
    'canRemoveItems',
  );
  const moveToPantry = useMoveToPantryModal({
    currentListId,
    items,
    correctStore: storeCorrection.correct,
  });

  const moveToAisle = useMoveToAisleModal();

  const actions: ShoppingListModalActions = {
    openAddItemSheet: addItemSheet.open,
    openAddItemManually: addItemSheet.openManually,
    openQuantityEdit: quantityEdit.openForItem,
    openPurchaseAmount: purchaseAmount.openForItem,
    openMoveToPantry: moveToPantry.openForItem,
    openMoveToAisle: moveToAisle.openForItem,
  };

  const anyVisible =
    addItemSheet.visible ||
    quantityEdit.visible ||
    purchaseAmount.visible ||
    moveToPantry.visible ||
    moveToAisle.visible;

  return (
    <ShoppingListModalActionsProvider actions={actions}>
      <AnySheetVisibleContext.Provider value={anyVisible}>
        {children}
      </AnySheetVisibleContext.Provider>

      <MoveToPantryModal
        visible={moveToPantry.visible}
        shoppingListItemId={moveToPantry.selectedItemId}
        pantries={moveToPantry.pantries}
        pantriesUnavailable={
          moveToPantry.pantriesState === 'error' ||
          moveToPantry.pantriesState === 'offline' ? (
            <DataStateView
              state={moveToPantry.pantriesState}
              onRetry={moveToPantry.retryPantries}
            />
          ) : undefined
        }
        selectedPantryId={moveToPantry.selectedPantryId}
        onClose={moveToPantry.close}
        onConfirm={moveToPantry.confirm}
        askPrice={asksPrice}
        currency={listCurrency}
        storeCorrection={storeCorrection}
        staysOnListReason={staysOnListReason}
      />

      <AddToShoppingListSheet
        visible={addItemSheet.visible}
        startStep={addItemSheet.startStep}
        shoppingListId={currentListId}
        onClose={addItemSheet.close}
        initialSearchQuery={searchQuery}
        onItemAdded={onSearchQueryClear}
      />

      <QuantityEditSheet
        visible={quantityEdit.visible}
        item={quantityEdit.selectedItem}
        onClose={quantityEdit.close}
        onSave={quantityEdit.save}
        loading={quantityEdit.isLoading}
      />

      <PurchaseAmountSheet
        visible={purchaseAmount.visible}
        item={purchaseAmount.selectedItem}
        currency={listCurrency}
        store={shopped.store}
        homeId={shopped.homeId}
        onClose={purchaseAmount.close}
        onConfirm={purchaseAmount.confirm}
        loading={purchaseAmount.isLoading}
        askPrice={tracksPrices}
      />

      <AislePickerSheet
        visible={moveToAisle.visible}
        line={moveToAisle.line}
        onMove={department => {
          void moveToAisle.moveTo(department);
        }}
        onClose={moveToAisle.close}
      />
    </ShoppingListModalActionsProvider>
  );
}
