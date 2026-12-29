import React, { useState } from 'react';
import { errorService } from '#services/errorService';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { useTranslation } from '#i18n';
import { ProductResultCard } from './ProductResultCard';
import { ActionButtons } from './ActionButtons';
import { StyleSheet } from 'react-native-unistyles';
import { useAddScannedItem } from '#features/barcode/hooks/useAddScannedItem';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import type { BarcodeSource } from '#features/barcode/types';
import type { ScannedItem } from '#features/barcode/domain/scannedItem';
import type { PurchaseStore } from '#entities/shoppingList/domain/purchase';
import { View } from 'react-native';
import { useGoneOffer } from '#features/pantry/hooks/useGoneOffer';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { ScanNutritionSection } from './ScanNutritionSection';
import {
  useStoreModeCart,
  type SheetPurchase,
} from '#features/shoppingList/hooks/useStoreModeCart';
import { PurchaseAmountSheet } from '#features/shoppingList/ui/PurchaseAmountSheet';
import { useProductDietaryAlerts } from '#features/barcode/hooks/useProductDietaryAlerts';
import { HouseholdCheckSection } from './HouseholdCheckSection';
import { ProductAlerts } from './ProductAlerts';
import { useStorePriceMemory } from '#features/barcode/hooks/useStorePriceMemory';
import { StorePriceSection } from './StorePriceSection';
import { useStoreShelfPrices } from '#features/catalog/hooks/useStoreShelfPrices';
import { StoreShelfPriceSection } from './StoreShelfPriceSection';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { useListAsksPrice } from '#features/shoppingList/hooks/useListAsksPrice';
import { useListCurrency } from '#features/shoppingList/hooks/useListCurrency';
import { useShoppedStore } from '#features/shoppingList/hooks/useShoppedStore';
import { useProductOrigin } from '#features/barcode/hooks/useProductOrigin';
import { ProductOriginSection } from './ProductOriginSection';
import { useProductBrandListings } from '#features/barcode/hooks/useProductBrandListings';
import { useBrandLists } from '#features/profile/hooks/useBrandLists';
import { AddToBrandListSheet } from '#features/profile/ui/AddToBrandListSheet';

export interface SearchResultsProps {
  item: ScannedItem;
  format?: string;
  onScanAnother: () => void;
  onEditItem?: () => void;
  onCreateVariant?: () => void;
  editActionLabel?: string;
  source?: BarcodeSource;
  shoppingListId?: string;
  /** Opens another barcode's result, for a household alternative. */
  onOpenBarcode?: (barcode: string) => void;
  /** Opens the user's brand lists, for a user who has none yet. */
  onOpenBrandLists?: () => void;
  /** Opens every nutrient the scanned product's facts state. */
  onOpenNutrition?: () => void;
}

export const SearchResults: React.FC<SearchResultsProps> = ({
  item,
  format,
  onScanAnother,
  onEditItem,
  onCreateVariant,
  editActionLabel,
  source,
  shoppingListId,
  onOpenBarcode,
  onOpenBrandLists,
  onOpenNutrition,
}) => {
  const { t } = useTranslation('barcode');
  const [isAdded, setIsAdded] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isAskingPrice, setIsAskingPrice] = useState(false);
  const [isAddingToList, setIsAddingToList] = useState(false);
  const { addToShoppingList } = useAddScannedItem(shoppingListId);
  const offerGone = useGoneOffer();
  const readingSystem = useReadingSystem();
  const cart = useStoreModeCart(
    source === 'storeMode' ? shoppingListId : undefined,
    item,
  );
  const household = useProductDietaryAlerts(item.id, shoppingListId);
  const origin = useProductOrigin(item.id, item.brandParentName);
  // Mounted per scan: a second read of the same lists asks nothing.
  const brandLists = useBrandLists();
  // The scanned barcode's own brand: the one a list matches on a scan.
  const scannedBrand =
    item.brandId && item.brandName
      ? { id: item.brandId, name: item.brandName }
      : null;
  const brandListings = useProductBrandListings(
    item.id,
    scannedBrand?.id ?? null,
    brandLists.loaded ? brandLists.lists : null,
  );
  // The unit the price sheet counts in: the matched line's, else the
  // product's own. A line with no unit of its own gets no comparison.
  const sheetUnit = cart.line ? cart.unit : item.trackingUnit;
  // Off, store mode shows no money: the price lines read nothing.
  const showPrices = useBudgetAndPricesEnabled();
  const storeModeListId = source === 'storeMode' ? shoppingListId : null;
  const asksPrice = useListAsksPrice(storeModeListId);
  const listCurrency = useListCurrency(storeModeListId);
  const prices = useStorePriceMemory(
    item.id,
    source === 'storeMode' && showPrices ? shoppingListId : undefined,
    sheetUnit ?? item.trackingUnit,
    listCurrency,
  );
  const shopped = useShoppedStore(storeModeListId);
  const shelfPrices = useStoreShelfPrices(item.id, storeModeListId, {
    storeId: shopped.store?.id,
    as: 'shoppedStore',
  });

  const reportAddFailure = (error: unknown) => {
    errorService.reportError(error, { operation: 'addItemFromSearch' });
    alertService.alert(t('labels.error'), t('errors.addItemFailed'));
  };

  /**
   * Ticks the line the scan fulfils, else adds the product and ticks it;
   * whether the product reached the cart.
   */
  const addToCart = async (paid: SheetPurchase | null): Promise<boolean> => {
    const lineId = cart.line?.id ?? (await addToShoppingList(item)).rowId;
    if (!lineId) {
      alertService.alert(t('labels.error'), t('errors.addItemFailedRetry'));
      return false;
    }
    // A tick answering false has told the user, refused or never sent.
    if (!(await cart.tick(lineId, paid))) return false;
    setIsAdded(true);
    onScanAnother();
    return true;
  };

  const handleAddItem = () => {
    if (isAdded || !shoppingListId) return;
    void executeWithLoadingState(
      async () => {
        if (source === 'storeMode') {
          await addToCart(null);
          return;
        }
        if ((await addToShoppingList(item)).outcome === 'reverted') {
          alertService.alert(t('labels.error'), t('errors.addItemFailedRetry'));
          return;
        }
        // An empty pack is what a person scans on to a list.
        const offer = offerGone({
          listId: shoppingListId,
          itemId: item.id,
          name: item.name,
        });
        if (offer) {
          toastService.success(
            t('addItemSheet.added', { name: item.name }),
            offer,
          );
        }
        setIsAdded(true);
        onScanAnother();
      },
      setIsLoading,
      reportAddFailure,
    );
  };

  const handlePrice = (
    quantity: number,
    totalPrice: number | null,
    picked: PurchaseStore | null,
  ) => {
    void executeWithLoadingState(
      async () => {
        // A failed add keeps the sheet open with what was typed.
        if (await addToCart({ quantity, totalPrice, picked }))
          setIsAskingPrice(false);
      },
      setIsLoading,
      reportAddFailure,
    );
  };

  // Determine button label based on source and state
  const getButtonLabel = () => {
    if (isAdded) {
      return t('labels.added');
    }
    if (source === 'storeMode') {
      return cart.inCart ? t('barcode.alreadyInCart') : t('barcode.addToCart');
    }

    return t('labels.addToShoppingList');
  };

  // Only a product not yet in the cart can be added with what it cost, and
  // only to a list that asks for prices.
  const canAddWithPrice =
    source === 'storeMode' && asksPrice && !cart.inCart && !isAdded;

  // A pantry's product is added from its scan list, and a deep link
  // (`scan/result`) names no destination: a button that silently no-ops is
  // worse than none.
  const isForList = source === 'shoppingList' || source === 'storeMode';
  const addActions =
    isForList && shoppingListId ? (
      <ActionButtons
        primaryAction={{
          label: getButtonLabel(),
          onPress: handleAddItem,
          disabled: isAdded || cart.inCart,
          loading: isLoading,
        }}
        alternateAction={
          canAddWithPrice
            ? {
                label: t('barcode.addToCartWithPrice'),
                onPress: () => setIsAskingPrice(true),
                // A second add racing the first could leave its tick unpriced.
                disabled: isLoading,
              }
            : undefined
        }
      />
    ) : null;

  return (
    <>
      <View style={styles.content}>
        <ProductResultCard
          item={item}
          readingSystem={readingSystem}
          format={format}
          onEditItem={onEditItem}
          onCreateVariant={onCreateVariant}
          editActionLabel={editActionLabel}
          alerts={
            household.alerts.length > 0 ? (
              <ProductAlerts
                name={item.name}
                alerts={household.alerts}
                isStale={household.check === 'stale'}
                alternatives={household.alternatives}
                onOpenAlternative={
                  onOpenBarcode
                    ? ({ primaryUpc }) => {
                        if (primaryUpc) onOpenBarcode(primaryUpc);
                      }
                    : undefined
                }
              />
            ) : null
          }
          brandLists={
            scannedBrand
              ? {
                  listings: brandListings.listings,
                  onAddToList: () => setIsAddingToList(true),
                }
              : undefined
          }
        />

        {/* The add sits right under the product. */}
        {addActions}

        <ScanNutritionSection
          nutrition={item.nutrition}
          onOpenDetails={onOpenNutrition}
        />

        <ProductOriginSection {...origin} />

        <HouseholdCheckSection
          check={household.check}
          caveat={household.caveat}
          restrictionsApply={household.restrictionsApply}
          onRetry={household.retry}
        />

        <StorePriceSection {...prices} />
        <StoreShelfPriceSection prices={shelfPrices} />
      </View>

      {!!scannedBrand && (
        <AddToBrandListSheet
          visible={isAddingToList}
          brand={scannedBrand}
          lists={brandLists.lists}
          unavailable={
            brandLists.state === 'offline' || brandLists.state === 'error'
              ? {
                  state: brandLists.state,
                  onRetry: () => {
                    void brandLists.refetch();
                  },
                }
              : undefined
          }
          onDismiss={() => setIsAddingToList(false)}
          onPick={(listId, reason) =>
            brandLists.addBrand(listId, scannedBrand, reason)
          }
          onMakeList={() => {
            setIsAddingToList(false);
            onOpenBrandLists?.();
          }}
        />
      )}

      {source === 'storeMode' && (
        <PurchaseAmountSheet
          visible={isAskingPrice}
          item={
            cart.line ?? {
              id: item.id,
              itemName: item.name,
              requestedQuantity: 1,
              unitName: item.trackingUnit?.symbol ?? null,
              estimatedPrice: null,
            }
          }
          currency={listCurrency}
          store={shopped.store}
          homeId={shopped.homeId}
          onClose={() => setIsAskingPrice(false)}
          onConfirm={handlePrice}
          loading={isLoading}
          describePrice={sheetUnit ? prices.compareToUsual : undefined}
        />
      )}
    </>
  );
};

const styles = StyleSheet.create(theme => ({
  // The screen scrolls it and pads its end past the home indicator.
  content: {
    gap: theme.layout.sectionGap,
  },
}));
