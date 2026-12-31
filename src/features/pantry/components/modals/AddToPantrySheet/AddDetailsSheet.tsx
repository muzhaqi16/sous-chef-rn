import { pantryTestIDs } from '#features/pantry/testIDs';
import React, { useState, useRef } from 'react';
import { useForm, useWatch, type Path, type PathValue } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PagerView, { type PagerViewRef } from 'react-native-pager-view';
import { StyleSheet } from 'react-native-unistyles';
import { usePantryItemSubmission } from '#features/pantry/hooks/usePantryItemSubmission';
import type {
  ItemCondition,
  StorageState,
} from '#entities/pantryItem/domain/pantryItem';
import { storageStateSetBy } from '#entities/storageLocation/domain/storageLocation';
import type { OfferedAcquisitionMethod } from '#features/pantry/utils/itemEnumLabels';
import { keptCategory } from '#entities/pantryItem/domain/keptCategory';
import { useCategories } from '#entities/category/categoryData';
import type { StorageLocationOption } from '#features/catalog/hooks/useStorageLocationAutocomplete';
import {
  useHeldUnitResolver,
  useResolveUnit,
} from '#features/catalog/hooks/useResolveUnit';

import { MainDetailsPage } from './MainDetailsPage';
import { DetailsPage } from './DetailsPage';
import { StoragePage } from './StoragePage';
import { StockSettingsPage } from './StockSettingsPage';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { PageIndicator } from '#components/molecules/PageIndicator/PageIndicator';
import { statesContents, takesContents } from '#domain/stockAmount';
import type { UnitType } from '#domain/measure';
import { reportValidationErrors } from '#utils/validation/common';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import { isOwnKey } from '#domain/isOwnKey';
import {
  addPantryItemSchema,
  addPantryItemDefaults,
  FIELD_PAGE,
} from '#features/pantry/utils/addPantryItemFormConfig';
import type { AddPantryItemFormData } from '#features/pantry/types';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { useUsesWithoutAccount } from '#store/useAppStore';

interface AddDetailsSheetProps {
  pantryId: string | undefined;
  prefilledItemName?: string;
  storageLocations?: readonly StorageLocationOption[];
  /** `back` when it opened from the search, `close` when the sheet opened here. */
  leading: 'back' | 'close';
  /** What the leading button does. */
  onClose: () => void;
  /** Item was created — the parent closes the whole sheet. */
  onSuccess: () => void;
}

export const AddDetailsSheet: React.FC<AddDetailsSheetProps> = ({
  pantryId,
  prefilledItemName = '',
  storageLocations = [],
  leading,
  onClose,
  onSuccess,
}) => {
  const { t } = useTranslation('pantry');
  const insets = useSafeAreaInsets();
  const pages = [
    t('addToPantry.pageMain'),
    t('labels.details'),
    t('labels.storage'),
    t('addToPantry.pageStock'),
  ];
  const pagerRef = useRef<PagerViewRef>(null);

  // Page state
  const [currentPage, setCurrentPage] = useState(0);

  // Mounted fresh each time the user enters the details step, so the defaults
  // come straight from props with no `reset`.
  const {
    control,
    handleSubmit,
    getValues,
    setValue,
    setError,
    trigger,
    setFocus,
    formState: { isDirty, isSubmitted },
  } = useForm<AddPantryItemFormData>({
    resolver: yupResolver(addPantryItemSchema),
    defaultValues: addPantryItemDefaults(prefilledItemName),
  });
  useSheetUnsavedInput(isDirty);

  // Subscribed, because the pages render from these values.
  const [
    unit,
    unitId,
    storageState,
    unitType,
    sizeInput,
    sizeUnitDisplay,
    expirationDate,
    storageLocation,
    storageNotes,
    condition,
    tags,
    storeName,
    acquisitionMethod,
  ] = useWatch({
    control,
    name: [
      'unit',
      'unitId',
      'storageState',
      'unitType',
      'sizeInput',
      'sizeUnitDisplay',
      'expirationDate',
      'storageLocation',
      'storageNotes',
      'condition',
      'tags',
      'storeName',
      'acquisitionMethod',
    ],
  });

  /**
   * Write a field the user did not type into directly — an autocomplete id, a
   * segmented-control choice, a date.
   */
  const setField = <K extends Path<AddPantryItemFormData>>(
    field: K,
    value: PathValue<AddPantryItemFormData, K>,
  ) => {
    setValue(field, value, { shouldDirty: true, shouldValidate: isSubmitted });
  };

  // Setter-shaped adapters, so the four page components keep their existing
  // `value` + `setValue` prop interfaces rather than each being rewritten.
  const setUnit = (v: string) => setField('unit', v);
  const setStorageState = (v: StorageState | null) =>
    setField('storageState', v);
  const setSizeUnit = (v: string) => setField('sizeUnitDisplay', v);
  const setExpirationDate = (v: Date | null) => setField('expirationDate', v);
  const setStorageLocation = (v: string) => setField('storageLocation', v);
  const setSelectedStorageLocationId = (v: string | null) =>
    setField('selectedStorageLocationId', v);
  const setStorageNotes = (v: string) => setField('storageNotes', v);
  const setCondition = (v: ItemCondition) => setField('condition', v);
  const setTags = (v: string) => setField('tags', v);
  const setStoreName = (v: string) => setField('storeName', v);
  const setStoreId = (v: string | null) => setField('storeId', v);
  const setAcquisitionMethod = (v: OfferedAcquisitionMethod) =>
    setField('acquisitionMethod', v);

  // Sent by id; the field has handed a picked store's name over as text.
  const handleStoreSelected = (id: string | null) => setStoreId(id);
  // A unit typed and not picked goes as the unit it names: a held one as it is
  // typed, else one the API names on confirm. Both go by id only.
  const { pickedOrHeld, unitNamedBy } = useHeldUnitResolver();
  const { unitToAdopt } = useResolveUnit();
  // `UnitAutocompleteField` has already written the picked unit's symbol.
  const handleUnitSelected = (
    id: string | null,
    _name: string | null,
    type?: UnitType | null,
  ) => {
    const named = pickedOrHeld(id, type, getValues('unit'));
    setField('unitId', named.id);
    setField('unitType', named.type);
    // These rules read the unit's text or kind and report on other fields.
    if (isSubmitted) void trigger(['unitId', 'quantityInput', 'sizeUnitId']);
  };
  const handleSizeUnitSelected = (
    id: string | null,
    _name: string | null,
    type?: UnitType | null,
  ) => {
    const named = pickedOrHeld(id, type, getValues('sizeUnitDisplay'));
    setField('sizeUnitId', named.id);
    setField('sizeUnitType', named.type);
  };
  const setAlertLevel = (typed: string) => {
    setField('minQuantity', typed);
    // The stock-up rule reads this level and reports on its own field.
    if (isSubmitted) void trigger('restockQuantity');
  };
  const [resolvingUnits, setResolvingUnits] = useState(false);
  const adoptTypedUnits = async () => {
    const typed = getValues();
    const [amountUnit, sizeUnit] = await Promise.all([
      unitToAdopt(typed.unit, typed.unitId),
      unitToAdopt(typed.sizeUnitDisplay, typed.sizeUnitId),
    ]);
    if (amountUnit) {
      setValue('unitId', amountUnit.id);
      setValue('unitType', amountUnit.type);
      setValue('unit', amountUnit.label);
    }
    if (sizeUnit) {
      setValue('sizeUnitId', sizeUnit.id);
      setValue('sizeUnitType', sizeUnit.type);
      setValue('sizeUnitDisplay', sizeUnit.label);
    }
  };

  const handleStorageLocationSelected = (
    locationId: string | null,
    location: StorageLocationOption | null,
  ) => {
    setSelectedStorageLocationId(locationId);
    const kept = storageStateSetBy(location);
    if (kept) setStorageState(kept);
  };

  // Handle page change
  const handlePageChange = (index: number) => {
    setCurrentPage(index);
    pagerRef.current?.setPage(index);
  };

  const { handleConfirm, loading } = usePantryItemSubmission({
    pantryId,
    onSuccess,
  });
  // A new category is the server's to make, so without an account only a held
  // one is kept.
  const categories = useCategories() ?? [];
  const withoutAccount = useUsesWithoutAccount();
  const confirm = async (form: AddPantryItemFormData) => {
    const { reason } = keptCategory(categories, form.category);
    if (withoutAccount && reason === 'unknown') {
      setError('category', { message: t('errors.unknownCategory') });
      handlePageChange(0);
      return;
    }
    await handleConfirm(form);
  };

  return (
    <View style={styles.container} testID={pantryTestIDs.addDetailsModal}>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('addToPantry.addItemDetails')}
          leading={leading}
          onClose={onClose}
          leadingTestID={pantryTestIDs.addDetailsCancelButton}
          titleTestID={pantryTestIDs.addDetailsTitle}
          confirm={{
            // `handleSubmit` validates first: an invalid form shows its message
            // on the field and jumps to that field's page. Only a valid form
            // reaches `handleConfirm`.
            onPress: () => {
              const validate = handleSubmit(confirm, formErrors => {
                reportValidationErrors(formErrors);
                const [firstField] = Object.keys(formErrors);
                if (
                  firstField === undefined ||
                  !isOwnKey(FIELD_PAGE, firstField)
                )
                  return;
                const page = FIELD_PAGE[firstField];
                // react-hook-form then focuses the first field in error it holds.
                if (page !== undefined) handlePageChange(page);
              });
              void executeWithLoadingState(
                adoptTypedUnits,
                setResolvingUnits,
              ).then(() => validate());
            },
            accessibilityLabel: t('labels.add'),
            loading: loading || resolvingUnits,
            testID: pantryTestIDs.addDetailsSubmitButton,
          }}
        />
      </SheetHeaderSlot>

      {/* Page Indicators */}
      <PageIndicator
        pages={pages}
        currentPage={currentPage}
        onPagePress={handlePageChange}
        testIDFor={pantryTestIDs.addDetailsPage}
      />

      <PagerView
        ref={pagerRef}
        style={styles.pager}
        initialPage={0}
        scrollEnabled={false}
        onPageSelected={e => setCurrentPage(e.nativeEvent.position)}
      >
        {/* Page 1: Main */}
        <MainDetailsPage
          control={control}
          setFocus={setFocus}
          expirationDate={expirationDate}
          setExpirationDate={setExpirationDate}
          storageState={storageState}
          setStorageState={setStorageState}
          insets={insets}
        />

        {/* Page 2: Details */}
        <DetailsPage
          control={control}
          unit={unit}
          unitInfo={unitNamedBy(unitId, unit) ?? null}
          setUnit={setUnit}
          handleUnitSelected={handleUnitSelected}
          holdsContents={takesContents(unitType)}
          isSized={statesContents({ unitType, sizeInput })}
          sizeUnit={sizeUnitDisplay}
          setSizeUnit={setSizeUnit}
          handleSizeUnitSelected={handleSizeUnitSelected}
          insets={insets}
        />

        {/* Page 3: Storage */}
        <StoragePage
          storageLocation={storageLocation}
          setStorageLocation={setStorageLocation}
          storageLocations={storageLocations}
          handleStorageLocationSelected={handleStorageLocationSelected}
          condition={condition}
          setCondition={setCondition}
          tags={tags}
          setTags={setTags}
          storageNotes={storageNotes}
          setStorageNotes={setStorageNotes}
          insets={insets}
        />

        {/* Page 4: Stock Settings */}
        <StockSettingsPage
          control={control}
          onAlertLevelChange={setAlertLevel}
          levelUnit={unitNamedBy(unitId, unit) ?? null}
          storeName={storeName}
          setStoreName={setStoreName}
          handleStoreSelected={handleStoreSelected}
          acquisitionMethod={acquisitionMethod}
          setAcquisitionMethod={setAcquisitionMethod}
          insets={insets}
        />
      </PagerView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  pager: {
    flex: 1,
  },
});
