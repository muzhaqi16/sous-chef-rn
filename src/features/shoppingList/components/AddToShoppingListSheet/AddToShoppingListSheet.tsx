import React, { useRef } from 'react';
import { useTranslation } from '#i18n';
import type { ListSuggestion } from '#features/shoppingList/domain/suggestion';
import {
  useShoppingListSuggestions,
  SHOPPING_SUGGESTIONS_LIMIT,
} from '#features/shoppingList/hooks/useShoppingListSuggestions';
import { toastService } from '#services/toastService';
import { useAddToShoppingList } from '#features/shoppingList/hooks/useAddToShoppingList';
import { useSuggestionDismissal } from '#features/catalog/hooks/useSuggestionDismissal';
import { useShowShoppingListImages } from '#features/shoppingList/hooks/useShowShoppingListImages';
import {
  ListAddOfferContext,
  type ListAddOffer,
} from '#features/shoppingList/context/ListAddOfferContext';
import { useFirstShopTourContext } from '#features/shoppingList/context/FirstShopTourContext';
import type { UseTutorialSequenceReturn } from '#hooks/ui/useTutorialSequence';
import { InlineTourHint } from '#components/molecules/InlineTourHint';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import {
  AddItemSheet,
  AddItemSheetContent,
} from '#features/catalog/ui/AddItemSheet/AddItemSheet';
import { useDeferredSheetFetch } from '#features/catalog/ui/AddItemSheet/useDeferredSheetFetch';
import { shoppingListSheetConfig } from '#features/shoppingList/components/AddToShoppingListSheet/shoppingListSheetConfig';
import { ShoppingListDetailsStep } from './ShoppingListDetailsStep';

interface AddToShoppingListSheetProps {
  visible: boolean;
  /** `details` opens on the form, for the + menu's "Add manually". */
  startStep?: 'search' | 'details';
  shoppingListId: string | undefined;
  onClose: () => void;
  /** Initial search query to pre-populate when sheet opens */
  initialSearchQuery?: string;
  /** Called when an item is successfully added */
  onItemAdded?: () => void;
}

interface ShoppingListAddContentProps
  extends Omit<AddToShoppingListSheetProps, 'visible'> {
  /** Read by the owner: the sheet renders outside the List's providers. */
  guide: UseTutorialSequenceReturn | undefined;
  /** Read by the owner too; none in store mode. */
  offerAfterAdd: ListAddOffer | null;
}

/**
 * One opening. The list's suggestions and adds are read here, under the
 * sheet's portal, so an add re-renders this content in place.
 */
function ShoppingListAddContent({
  startStep,
  shoppingListId,
  onClose,
  initialSearchQuery = '',
  onItemAdded,
  guide,
  offerAfterAdd,
}: ShoppingListAddContentProps) {
  const { t } = useTranslation('shoppingList');
  const { addItem } = useAddToShoppingList({ shoppingListId });
  const showImages = useShowShoppingListImages();

  const shouldFetch = useDeferredSheetFetch({
    open: !!shoppingListId,
    contextId: shoppingListId,
    deferFetch: shoppingListSheetConfig.deferFetch,
  });
  const suggestionsResult = useShoppingListSuggestions({
    shoppingListId,
    limit: SHOPPING_SUGGESTIONS_LIMIT,
    skip: !shouldFetch,
  });

  const { dismissSuggestion } = useSuggestionDismissal('SHOPPING');

  // Items whose add is in flight: a second tap on the same one is dropped, a
  // tap on another goes ahead.
  const pendingItemIds = useRef(new Set<string>());

  // Item created from the details form — refresh suggestions and close the sheet.
  const handleAddDetailsSuccess = () => {
    suggestionsResult.refetch();
    onItemAdded?.();
    onClose();
  };

  /**
   * Adds one catalog item, taking it off the suggestion lists at once. The
   * toast fires ahead of the result: a queued create has none to wait for.
   */
  const quickAdd = async (item: {
    itemId: string;
    name: string;
    unitId: string | undefined;
  }) => {
    if (!shoppingListId || pendingItemIds.current.has(item.itemId)) return;
    pendingItemIds.current.add(item.itemId);
    suggestionsResult.takeOut(item.itemId);
    toastService.success(
      t(shoppingListSheetConfig.quickAdd.toastMessageKey, { name: item.name }),
      offerAfterAdd?.({ ...item, listId: shoppingListId }),
    );

    const outcome = await addItem({
      itemId: item.itemId,
      itemName: item.name,
      unitId: item.unitId,
    });
    pendingItemIds.current.delete(item.itemId);
    if (outcome === 'reverted') {
      // Put the tile back and correct the toast that already fired.
      suggestionsResult.putBack(item.itemId);
      toastService.error(t('errors.addItemFailedRetry'));
      return;
    }
    suggestionsResult.settle(item.itemId);
    onItemAdded?.();
  };

  const handleQuickAddSuggestion = (shoppingItem: ListSuggestion) =>
    quickAdd({
      itemId: shoppingItem.itemId,
      name: shoppingItem.name,
      // The API's one-tap unit: an Add Again row's own unit, else the item's.
      unitId: shoppingItem.defaultUnitId ?? undefined,
    });

  const handleDismissSuggestion = (item: ListSuggestion) => {
    dismissSuggestion({ itemId: item.itemId, name: item.name });
  };

  // The guide's add step, in the sheet from its first frame: arriving later,
  // it would push the rows down under the finger reaching for them. Adding,
  // however done, continues the guide.
  const step = guide?.inlineStep;
  const tutorialHintElement =
    guide && step ? (
      <InlineTourHint
        text={suggestionsResult.state === 'ready' ? step.title : step.subtitle}
        stepIndex={step.stepIndex}
        totalSteps={step.totalSteps}
        onClose={guide.pause}
        onEnd={guide.skipAll}
        testID={shoppingListTestIDs.tourSheetHint}
      />
    ) : undefined;

  return (
    <AddItemSheetContent
      onClose={onClose}
      config={shoppingListSheetConfig}
      suggestions={suggestionsResult}
      onQuickAddSearchSuggestion={item =>
        quickAdd({
          itemId: item.id,
          name: item.name,
          unitId: item.defaultUnit?.id,
        })
      }
      onQuickAddSuggestion={handleQuickAddSuggestion}
      onDismissSuggestion={handleDismissSuggestion}
      startStep={startStep}
      initialSearchQuery={initialSearchQuery}
      showImages={showImages}
      tutorialHint={tutorialHintElement}
      renderDetails={({ goBack, leading, itemName }) => (
        <ShoppingListDetailsStep
          shoppingListId={shoppingListId}
          prefilledItemName={itemName}
          leading={leading}
          onClose={goBack}
          onSuccess={handleAddDetailsSuccess}
        />
      )}
    />
  );
}

export const AddToShoppingListSheet: React.FC<AddToShoppingListSheetProps> = ({
  visible,
  startStep,
  shoppingListId,
  onClose,
  initialSearchQuery,
  onItemAdded,
}) => {
  const guide = useFirstShopTourContext()?.guide;
  const offerAfterAdd = ListAddOfferContext.useOptionalValue();
  return (
    <AddItemSheet
      visible={visible}
      contextId={shoppingListId}
      onClose={onClose}
    >
      <ShoppingListAddContent
        startStep={startStep}
        shoppingListId={shoppingListId}
        onClose={onClose}
        initialSearchQuery={initialSearchQuery}
        onItemAdded={onItemAdded}
        guide={guide}
        offerAfterAdd={offerAfterAdd}
      />
    </AddItemSheet>
  );
};
