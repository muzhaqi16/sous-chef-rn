import React, { useState } from 'react';
import { useTranslation } from '#i18n';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { Sheet } from '#components/templates/Sheet';
import { StyleSheet } from 'react-native-unistyles';

import { LoadingBranded } from '#components/molecules/Loading';
import { ErrorState } from '#components/molecules/ErrorState';
import { NeedsAccountState } from '#components/organisms/NeedsAccountState';
import { useUsesWithoutAccount } from '#store/useAppStore';
import { ItemNotFound } from '../components/ItemNotFound';
import { SearchResults } from '../components/SearchResults';
import AddItemForm from '#features/catalog/ui/AddItemForm/AddItemForm';
import type { AddItemFormMode } from '#features/catalog/domain/itemForm';
import type { AddItemFormInitialData } from '#domain/items/createItemMapping';
import { SuggestEditForm } from '../components/SuggestEditForm';
import type { StaticScreenProps } from '@react-navigation/native';
import { useBottomSheetState } from '#features/barcode/store/barcodeScannerStore';
import { useSearchResults } from '../hooks/useSearchResults';
import type { BarcodeSource } from '#features/barcode/types';
import type { ScannedItem } from '#features/barcode/domain/scannedItem';
import type { ScannedPack } from '#domain/items/suggestItemChanges';
import { Screen } from '#components/templates/Screen';
import { writesItemDirectly } from '#domain/itemWriteAccess';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';

/**
 * A variant's form, from the scanned item: no photo, since the variant's
 * photos are only those uploaded to it.
 */
function buildInitialDataFromItem(item: ScannedItem): AddItemFormInitialData {
  return {
    name: item.name,
    description: item.description,
    upc: item.upc,
    vendor: item.brandName,
    brandId: item.brandId,
    brandName: item.brandName,
    type: item.type,
    storageState: item.storageState,
    shelfLifeDays: item.shelfLifeDays,
    shelfLifeOpenedDays: item.shelfLifeOpenedDays,
    tags: item.tags?.slice(),
    categoryIds: item.categories?.map(c => c.id),
  };
}

/** The pack the scanned barcode's record reported, for a correction of it. */
function scannedPackOf(item: ScannedItem): ScannedPack | undefined {
  if (!item.variationId) return undefined;
  return {
    netWeight: item.netWeight,
    netWeightKind: item.netWeightKind,
    displayUnit: item.displayUnit,
    brandId: item.brandId,
    brandName: item.brandName,
  };
}

export const SearchResultsScreen: React.FC<
  StaticScreenProps<{
    barcode: string;
    format: string;
    source?: BarcodeSource;
    pantryId?: string;
    shoppingListId?: string;
    /** Opened from a scan list, which holds the product and is gone back to. */
    isListed?: boolean;
  }>
> = ({ route }) => {
  const { barcode, format, source, pantryId, shoppingListId, isListed } =
    route.params;

  const { t } = useTranslation('barcode');
  const {
    goBack,
    navigation,
    toSearchResults,
    toBrandLists,
    toNutritionScreen,
  } = useAppNavigation();

  const [sheetMode, setSheetMode] = useState<AddItemFormMode>('create');

  const { scannerSheetVisible, hideBottomSheet, showBottomSheet } =
    useBottomSheetState();

  const withoutAccount = useUsesWithoutAccount();
  const showPrices = useBudgetAndPricesEnabled();
  const { item, loading, error, addingItem, handleAddItem, handleRetry } =
    useSearchResults(
      barcode,
      format,
      pantryId,
      // Store mode's prices ride the lookup only where they show.
      shoppingListId
        ? {
            id: shoppingListId,
            withPrices: source === 'storeMode' && showPrices,
          }
        : undefined,
      source,
      isListed,
    );

  // Pop SearchResults and return to the scanner beneath it.
  const handleScanAnother = () => goBack();

  const handleBackPress = () => {
    // Dismiss the Barcode modal stack to reveal Home
    const rootNavigator = navigation.getParent();
    if (rootNavigator?.canGoBack()) {
      rootNavigator.goBack();
    } else {
      goBack();
    }
  };

  const openSheet = (mode: AddItemFormMode) => {
    setSheetMode(mode);
    showBottomSheet();
  };

  const formInitialData =
    item && sheetMode === 'variant'
      ? buildInitialDataFromItem(item)
      : undefined;

  // Cosmetic only — the sheet re-reads the flags from the item's snapshot.
  const editActionLabel =
    item && writesItemDirectly(item)
      ? t('labels.edit')
      : t('labels.suggestEdit');

  // Withholding onEditItem drops the action rather than offering an edit that
  // could only be refused on submit.
  const isReadOnly = !!item && !item.canEdit && !item.canSuggest;

  const renderContent = () => {
    if (withoutAccount) {
      return (
        <NeedsAccountState title={t('withoutAccount.lookingUpProducts')} />
      );
    }

    if (loading && !item) {
      return (
        <LoadingBranded
          message={t('searchResults.searching')}
          submessage={
            barcode ? t('barcode.barcodeValue', { barcode }) : undefined
          }
        />
      );
    }

    if (item) {
      const { nutrition } = item;
      return (
        <SearchResults
          key={item.id}
          item={item}
          format={format}
          onScanAnother={handleScanAnother}
          onEditItem={isReadOnly ? undefined : () => openSheet('edit')}
          onCreateVariant={() => openSheet('variant')}
          editActionLabel={editActionLabel}
          source={source}
          shoppingListId={shoppingListId}
          // An empty format lets the lookup detect the barcode's kind.
          onOpenBarcode={alternative =>
            toSearchResults({
              barcode: alternative,
              format: '',
              source,
              pantryId,
              shoppingListId,
              isListed,
            })
          }
          onOpenBrandLists={toBrandLists}
          onOpenNutrition={
            nutrition
              ? () =>
                  toNutritionScreen({
                    itemId: item.id,
                    itemName: item.name,
                    nutritionFacts: nutrition.facts,
                    typicalOf: nutrition.typicalOf,
                  })
              : undefined
          }
        />
      );
    }

    if (error) {
      return (
        <ErrorState
          title={t('errors.searchFailed')}
          message={error}
          onRetry={handleRetry}
        />
      );
    }

    return (
      <ItemNotFound barcode={barcode} onAddItem={() => openSheet('create')} />
    );
  };

  return (
    <Screen
      header={{
        title: t('searchResults.title'),
        ...(isListed
          ? { back: goBack }
          : {
              close: handleBackPress,
              actions: [
                {
                  icon: 'qr-code-outline',
                  accessibilityLabel: t('labels.scanAnother'),
                  onPress: handleScanAnother,
                },
              ],
            }),
      }}
    >
      {renderContent()}

      <Sheet
        mode="form"
        // The form shown owns the bar, with its own confirm.
        headerFromContent
        visible={scannerSheetVisible}
        onDismiss={hideBottomSheet}
        // Over the scanner's own screen, which a `switch` would minimize.
        modalOptions={{ stackBehavior: 'push' }}
        style={styles.bottomSheetContent}
      >
        {sheetMode === 'edit' && item ? (
          <SuggestEditForm
            key={`edit-${item.id}`}
            itemId={item.id}
            barcode={barcode}
            format={format}
            scan={scannedPackOf(item)}
            onClose={hideBottomSheet}
          />
        ) : (
          <AddItemForm
            key={sheetMode}
            barcode={barcode}
            format={format}
            mode={sheetMode}
            initialData={formInitialData}
            onSubmit={handleAddItem}
            onClose={hideBottomSheet}
            loading={addingItem}
          />
        )}
      </Sheet>
    </Screen>
  );
};

const styles = StyleSheet.create({
  bottomSheetContent: {
    flex: 1,
  },
});
