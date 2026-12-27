import React, { useEffect, useState } from 'react';
import { errorService } from '#services/errorService';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { useTranslation } from '#i18n';
import { ProductResultCard } from './ProductResultCard';
import { ActionButtons } from './ActionButtons';
import { StyleSheet } from 'react-native-unistyles';
import { useAddScannedItem } from '#features/barcode/hooks/useAddScannedItem';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import type { BarcodeSource, ScanAmount } from '#features/barcode/types';
import type { ScannedItem } from '#features/barcode/domain/scannedItem';
import type { PurchaseStore } from '#entities/shoppingList/domain/purchase';
import { View } from 'react-native';
import { useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { useSetPendingPantryScrollToTop } from '#store/useAppStore';
import { useUnitIndex, useUnits } from '#entities/unit/unitData';
import { useResolveUnit } from '#features/catalog/hooks/useResolveUnit';
import { formatAmountLeft } from '#features/pantry/hooks/usePantryItemTransformation';
import { useGoneOffer } from '#features/pantry/hooks/useGoneOffer';
import { useHeldStacks } from '#features/pantry/hooks/useHeldStacks';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { reportValidationErrors } from '#utils/validation/common';
import { ScanAmountSection } from './ScanAmountSection';
import { ScanNutritionSection } from './ScanNutritionSection';
import {
  labelPieceOf,
  packageUnitFields,
  packageUnitOf,
  scanAmountDefaults,
  scanAmountOf,
  scanAmountSchema,
  type ScanAmountFormValues,
} from './scanAmountFormConfig';
import {
  useStoreModeCart,
  type SheetPurchase,
} from '#features/shoppingList/hooks/useStoreModeCart';
import { PurchaseAmountSheet } from '#features/shoppingList/ui/PurchaseAmountSheet';
import { useProductDietaryAlerts } from '#features/barcode/hooks/useProductDietaryAlerts';
import { HouseholdAlertsSection } from './HouseholdAlertsSection';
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
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';

const SIZE_FIELDS = [
  'packageSize',
  'stockAmountPackagesSize',
  'measurementProfile',
];
const UNIT_FIELDS = [
  'trackingUnit',
  'stockAmountMeasuredUnit',
  'stockAmountPackagesUnit',
];
const COUNT_FIELDS = ['stockAmountMeasuredValue', 'stockAmountPackagesCount'];

/**
 * The amount field a refusal names, by its path key (`stockAmountMeasuredUnit`),
 * so it is shown there and not alerted; the whole `stockAmount` is alerted.
 */
const amountFieldOf = (
  field: string | undefined,
): 'quantityInput' | 'unitId' | 'sizeInput' | null => {
  if (!field) return null;
  const startsAny = (keys: readonly string[]) =>
    keys.some(key => field.startsWith(key));
  if (startsAny(SIZE_FIELDS)) return 'sizeInput';
  if (startsAny(UNIT_FIELDS)) return 'unitId';
  if (startsAny(COUNT_FIELDS)) return 'quantityInput';
  return null;
};

export interface SearchResultsProps {
  item: ScannedItem;
  format?: string;
  onScanAnother: () => void;
  onEditItem?: () => void;
  onCreateVariant?: () => void;
  editActionLabel?: string;
  source?: BarcodeSource;
  pantryId?: string;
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
  pantryId,
  shoppingListId,
  onOpenBarcode,
  onOpenBrandLists,
  onOpenNutrition,
}) => {
  const { t } = useTranslation('barcode');
  const [isAdded, setIsAdded] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isEditingAmount, setIsEditingAmount] = useState(false);
  const [isAskingPrice, setIsAskingPrice] = useState(false);
  const [isAddingToList, setIsAddingToList] = useState(false);
  const setPendingPantryScrollToTop = useSetPendingPantryScrollToTop();
  const { addToPantry, addToShoppingList } = useAddScannedItem({
    pantryId,
    shoppingListId,
  });
  const offerGone = useGoneOffer();
  const units = useUnits() ?? [];
  const unitIndex = useUnitIndex();
  // Live: the pantry may finish loading, or a member add one, while open.
  const held = useHeldStacks(pantryId, item.id);
  const packageUnit = packageUnitOf(item, held.seedUnit, units);
  // Read once: the form starts from it, and a send compares against it.
  const readingSystem = useReadingSystem();
  const [prefilledAmount] = useState(() =>
    scanAmountDefaults(item, packageUnit, readingSystem),
  );
  const amountForm = useForm<ScanAmountFormValues>({
    resolver: yupResolver(scanAmountSchema),
    defaultValues: prefilledAmount,
  });
  useSheetUnsavedInput(amountForm.formState.isDirty);
  // The stack an add in the unit the form now states joins.
  const joinedStack = held.joinedIn(
    useWatch({ control: amountForm.control, name: 'unitId' }),
  );
  // The device's units hydrate after mount: a unit field still empty takes
  // the package unit once they do.
  useEffect(() => {
    const { getValues, setValue } = amountForm;
    if (!packageUnit || getValues('unitId') || getValues('unitDisplay')) return;
    const fields = packageUnitFields(packageUnit);
    setValue('unitDisplay', fields.unitDisplay);
    setValue('unitType', fields.unitType);
    setValue('unitId', fields.unitId, { shouldValidate: true });
  }, [amountForm, packageUnit]);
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

  const onPantryAdded = () => {
    setIsAdded(true);
    setPendingPantryScrollToTop(true);
    onScanAnother();
  };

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

  /** A refusal the amount's fields can show goes on its field; any other is alerted. */
  const showPantryRefusal = (reason: string, field?: string) => {
    const onField = amountFieldOf(field);
    if (!onField) {
      alertService.alert(t('labels.error'), reason);
      return;
    }
    setIsEditingAmount(true);
    amountForm.setError(onField, { type: 'server', message: reason });
  };

  const addItem = (amount: ScanAmount | null, expiresOn: string | null) => {
    void executeWithLoadingState(
      async () => {
        if (source === 'pantry' && pantryId && amount) {
          // A held product joins its stack, or opens one of its own; a date
          // stated is the new package's.
          const outcome = await addToPantry(item, amount, expiresOn);
          if (outcome.status === 'rejected') {
            showPantryRefusal(outcome.reason, outcome.field);
            return;
          }
          onPantryAdded();
        } else if (source === 'shoppingList' && shoppingListId) {
          if ((await addToShoppingList(item)).outcome === 'reverted') {
            alertService.alert(
              t('labels.error'),
              t('errors.addItemFailedRetry'),
            );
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
        } else if (source === 'storeMode' && shoppingListId) {
          await addToCart(null);
        } else {
          alertService.alert(
            t('labels.error'),
            t('errors.missingRequiredInfo'),
          );
        }
      },
      setIsLoading,
      reportAddFailure,
    );
  };

  // A unit typed and not picked goes as the unit it names, asking the API for a
  // spelling the device does not hold; one naming none is refused on its field.
  const { unitToAdopt } = useResolveUnit();
  const adoptTypedUnits = async () => {
    const { getValues, setValue } = amountForm;
    const values = getValues();
    const [unit, sizeUnit] = await Promise.all([
      unitToAdopt(values.unitDisplay, values.unitId),
      unitToAdopt(values.sizeUnitDisplay, values.sizeUnitId),
    ]);
    if (unit) {
      setValue('unitId', unit.id);
      setValue('unitType', unit.type);
      setValue('unitDisplay', unit.label);
    }
    if (sizeUnit) {
      setValue('sizeUnitId', sizeUnit.id);
      setValue('sizeUnitType', sizeUnit.type);
      setValue('sizeUnitDisplay', sizeUnit.label);
    }
  };

  // An invalid amount opens its fields, so the message shows where it applies.
  const validatePantryAdd = amountForm.handleSubmit(
    values =>
      addItem(
        scanAmountOf(values, prefilledAmount, unitIndex, {
          labelPiece: labelPieceOf(item),
        }),
        values.expiresOn,
      ),
    errors => {
      setIsEditingAmount(true);
      reportValidationErrors(errors);
    },
  );

  const handleAddItem = () => {
    if (!source || isAdded) {
      return;
    }
    if (source === 'pantry') {
      // Loading while the API is asked, so a second tap adds nothing twice.
      void executeWithLoadingState(adoptTypedUnits, setIsLoading).then(() =>
        validatePantryAdd(),
      );
      return;
    }
    addItem(null, null);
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

    return source === 'pantry'
      ? t('addItemSheet.addToPantry')
      : t('labels.addToShoppingList');
  };

  // Only a product not yet in the cart can be added with what it cost, and
  // only to a list that asks for prices.
  const canAddWithPrice =
    source === 'storeMode' && asksPrice && !cart.inCart && !isAdded;

  // No source means no destination: only a deep link (`scan/result`) lands here
  // without one, and a button that silently no-ops is worse than none. The
  // header's scan button is the way on either way.
  const addActions = source ? (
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
  const addsToPantry = source === 'pantry' && !!pantryId;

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
          brandLists={
            scannedBrand
              ? {
                  listings: brandListings.listings,
                  onAddToList: () => setIsAddingToList(true),
                }
              : undefined
          }
        />

        {/* The add sits with what it adds: in the pantry's amount card, else
            right under the product. */}
        {addsToPantry ? (
          <ScanAmountSection
            form={amountForm}
            editing={isEditingAmount}
            onEdit={() => setIsEditingAmount(true)}
            joins={
              joinedStack
                ? {
                    amount: formatAmountLeft(joinedStack, readingSystem),
                    unitId: joinedStack.unitId,
                  }
                : null
            }
            action={addActions}
          />
        ) : (
          addActions
        )}

        <ScanNutritionSection
          nutrition={item.nutrition}
          onOpenDetails={onOpenNutrition}
        />

        <ProductOriginSection {...origin} />

        <HouseholdAlertsSection
          {...household}
          onRetry={household.retry}
          onOpenAlternative={
            onOpenBarcode
              ? alternative => {
                  if (alternative.primaryUpc) {
                    onOpenBarcode(alternative.primaryUpc);
                  }
                }
              : undefined
          }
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
