import React, { useEffect, useRef, useState } from 'react';
import { alertService } from '#services/alertService';
import { useTranslation } from '#i18n';
import { useShoppingListItemWrites } from '#features/shoppingList/hooks/useShoppingListItemWrites';
import { FormScreen } from '#components/templates/FormScreen';
import { SubScreen } from '#components/templates/SubScreen';
import { DataStateView } from '#components/organisms/DataStateView';
import { FormInput } from '#components/atoms/FormInput';
import { ItemAutocompleteField } from '#features/catalog/ui/autocomplete/ItemAutocompleteField';
import { UnitAutocompleteField } from '#features/catalog/ui/autocomplete/UnitAutocompleteField';
import { CategoryAutocompleteField } from '#features/catalog/ui/autocomplete/CategoryAutocompleteField';
import { BrandAutocompleteField } from '#features/catalog/ui/autocomplete/BrandAutocompleteField';
import { StoreAutocompleteField } from '#features/catalog/ui/autocomplete/StoreAutocompleteField';
import { EditableCounter } from '#components/molecules/EditableCounter';
import { FieldRow } from '#components/atoms/FieldRow';
import { SegmentedControl } from '#components/molecules/SegmentedControl';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useFormScreenExit } from '#hooks/navigation/useFormScreenExit';
import {
  PRIORITY_OPTIONS,
  priorityValueOf,
  priorityOptionOf,
  priorityLabelKey,
} from '#features/shoppingList/utils/priority';
import type { StaticScreenProps } from '@react-navigation/native';
import { Controller } from 'react-hook-form';
import { reportValidationErrors } from '#utils/validation/common';
import type { ShoppingItemFormData } from '#features/shoppingList/hooks/shoppingItemFormConfig';
import { useShoppingListItemForm } from '#features/shoppingList/hooks/useShoppingListItemForm';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import {
  normalizeNumericTextForApi,
  parseDecimalInput,
} from '#utils/parseDecimalInput';
import { localizeNumericHint } from '#utils/formatters/number';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { refByIdOrName, typedItemRef } from '#utils/refInput';
import { unitLabel } from '#utils/formatQuantity';
import { MAX_SHOPPING_NOTE_LENGTH } from '#features/shoppingList/domain/noteLimit';
import { useListCurrency } from '#features/shoppingList/hooks/useListCurrency';
import { usePreferredCurrency } from '#hooks/settings/useMoney';
import { HeldDataGate } from '#components/templates/HeldDataGate';

type RouteParams = {
  listId: string;
  itemId?: string;
  initialItemName?: string;
};

const AddEditItemContent: React.FC<StaticScreenProps<RouteParams>> = ({
  route,
}) => {
  const { t } = useTranslation('shoppingList');
  // Off, the line is added and edited with no price.
  const showPrices = useBudgetAndPricesEnabled();
  const navigation = useAppNavigation();
  const { listId, itemId } = route.params;
  // A line's estimate is in its list's currency.
  const listCurrency = useListCurrency(listId);
  const preferredCurrency = usePreferredCurrency();
  const currency = listCurrency ?? preferredCurrency;
  // Extract initialItemName (only present when navigating from AddItem route)
  const initialItemName =
    'initialItemName' in route.params
      ? route.params.initialItemName
      : undefined;
  const isEdit = !!itemId;

  const {
    control,
    handleSubmit,
    errors,
    values: {
      unit,
      notes,
      category,
      estimatedPrice,
      priority,
      storeName,
      brand,
      netWeight,
    },
    setFieldValue,
    setFromItem,
    buildUnitInput,
    buildDirtyInput,
    parseNetWeightInput,
    parseQuantityInput,
    hasDirtyFields,
  } = useShoppingListItemForm(
    // A name carried in is where the form starts, not what was typed here.
    !isEdit && initialItemName ? { itemName: initialItemName } : undefined,
  );
  const { unsavedChanges, leave } = useFormScreenExit(hasDirtyFields);
  const [saving, setSaving] = useState(false);

  const { itemData, itemState, retryItem, createItem, updateItem } =
    useShoppingListItemWrites(listId, isEdit ? itemId : undefined);

  // Seeded once per item: the save's own cache write and a refusal's refetch
  // both re-deliver `itemData`, and re-seeding would drop what the user typed.
  const seededItemIdRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!itemData) return;
    if (seededItemIdRef.current === itemData.id) return;
    seededItemIdRef.current = itemData.id;
    setFromItem(itemData);
  }, [itemData, setFromItem]);

  // Handle unit selection from autocomplete
  const handleUnitSelect = (unitId: string | null) => {
    setFieldValue('selectedUnitId', unitId);
  };

  // The field hands a picked brand's name over as text; this keeps its id,
  // cleared again when the name is typed instead.
  const handleBrandSelect = (id: string | null) => {
    setFieldValue('brandId', id);
  };

  // Only the id: `UnitAutocompleteField` has already written the SYMBOL through
  // `onChangeText`, and writing the `name` here would turn "g" into "gram",
  // unlike what `setFromItem` repopulates or the item detail renders.
  const handleNetWeightUnitSelect = (id: string | null) => {
    setFieldValue('netWeightUnitId', id);
  };

  // Reads the submitted values: `values` is the last render's, which a Save
  // pressed straight after typing outruns.
  const handleSave = (submitted: ShoppingItemFormData) => {
    void executeWithLoadingState(
      async () => {
        const unitData = await buildUnitInput();

        if (isEdit) {
          // Only send changed fields - sends raw quantityInput string
          const input = await buildDirtyInput(currency);
          if (Object.keys(input).length === 0) {
            leave();
            return;
          }
          // A version conflict offers Refresh: leaving lets the list refetch.
          const updated = await updateItem(
            itemId,
            input,
            { brand: submitted.brand, store: submitted.storeName },
            leave,
          );
          if (updated) leave();
          return;
        }

        const netWeightValue = parseNetWeightInput();
        const brandName = submitted.brand.trim();
        // API text: a comma device's "2,2" is refused as sent.
        const apiQuantityText = normalizeNumericTextForApi(
          submitted.quantityInput,
        );

        const created = await createItem(
          {
            itemName: submitted.itemName,
            quantity: parseQuantityInput() ?? 1,
            quantityInput: apiQuantityText,
            unitLabel: submitted.unit || null,
            categoryName: submitted.category || null,
            unitId: unitData.unit?.id ?? undefined,
            labels: { brand: brandName, store: submitted.storeName },
          },
          {
            item: typedItemRef(submitted.itemName),
            // FlexibleQuantity text: "1/3", "1 1/4", "0.5".
            quantity: apiQuantityText,
            ...unitData,
            notes: submitted.notes,
            categoryName: submitted.category,
            ...(showPrices &&
              submitted.estimatedPrice && {
                pricing: {
                  estimatedPrice: {
                    amount: parseDecimalInput(submitted.estimatedPrice),
                    currencyCode: currency,
                  },
                },
              }),
            // Always sent (0/1/2) so "low" persists, and so an edit can lower
            // priority back to it.
            priority: submitted.priority,
            ...(submitted.storeId && {
              storePrefs: { preferredStoreId: submitted.storeId },
            }),
            brand: refByIdOrName(submitted.brandId, brandName),
            // Both or neither: the schema refuses a weight without a resolved
            // unit id, so reaching here with one and not the other cannot happen.
            ...(netWeightValue !== undefined &&
              submitted.netWeightUnitId && {
                netWeight: {
                  netWeight: netWeightValue,
                  netWeightUnitId: submitted.netWeightUnitId,
                },
              }),
          },
        );

        // A refused create is reverted and alerted by the hook; a created or
        // queued one is in the cache, so the form can close.
        if (created) leave();
      },
      setSaving,
      () => {
        alertService.alert(
          t('labels.error'),
          t('shoppingListScreens.failedToUpdateAdd', {
            action: isEdit
              ? t('shoppingListScreens.actionUpdate')
              : t('shoppingListScreens.actionAdd'),
          }),
        );
      },
    );
  };

  const formTestIDs = isEdit
    ? shoppingListTestIDs.editItemForm
    : shoppingListTestIDs.addItemForm;

  // No Save without the line: there is no version to send, and the form would
  // stand defaults in for values the device does not know.
  if (isEdit && itemState !== 'ready') {
    return (
      <SubScreen
        title={t('labels.editItem')}
        testID={formTestIDs.screen}
        scroll="none"
      >
        <DataStateView
          state={itemState}
          onRetry={() => {
            void retryItem();
          }}
        />
      </SubScreen>
    );
  }

  return (
    <FormScreen
      title={isEdit ? t('labels.editItem') : t('labels.addItem')}
      onClose={() => navigation.goBack()}
      onSave={() => {
        void handleSubmit(handleSave, reportValidationErrors)();
      }}
      loading={saving}
      unsavedChanges={unsavedChanges}
      testID={formTestIDs.screen}
      submitButtonTestID={formTestIDs.submitButton}
    >
      {/* Item Name Field - Use autocomplete for new items only */}
      <Controller
        control={control}
        name="itemName"
        render={({ field: { value, onChange, ref } }) =>
          isEdit ? (
            <FormInput
              ref={ref}
              label={t('labels.itemName')}
              required
              error={errors.itemName?.message}
              value={value}
              onChangeText={onChange}
              placeholder={t('shoppingListScreens.itemNamePlaceholder')}
              autoFocus
              testID={formTestIDs.nameInput}
            />
          ) : (
            <ItemAutocompleteField
              variant="modal"
              label={t('labels.itemName')}
              error={errors.itemName?.message}
              value={value}
              onChangeText={onChange}
              // The field has handed over the picked name; its unit and
              // category follow.
              onSelectItem={item => {
                const seededUnit = unitLabel(item.defaultUnit);
                if (seededUnit) setFieldValue('unit', seededUnit);
                if (item.defaultUnit?.id) {
                  setFieldValue('selectedUnitId', item.defaultUnit.id);
                }
                if (item.category?.name) {
                  setFieldValue('category', item.category.name);
                }
              }}
              placeholder={t('shoppingListScreens.itemNamePlaceholder')}
              required
              testID={formTestIDs.nameInput}
            />
          )
        }
      />

      {/* Brand */}
      <BrandAutocompleteField
        variant="modal"
        label={t('labels.brand')}
        value={brand}
        onChangeText={text => setFieldValue('brand', text)}
        onBrandSelected={handleBrandSelect}
        placeholder={t('shoppingListScreens.brandPlaceholder')}
        testID={formTestIDs.brandInput}
      />

      {/* Category Field */}
      <CategoryAutocompleteField
        variant="modal"
        label={t('labels.category')}
        value={category}
        onChangeText={text => setFieldValue('category', text)}
        placeholder={t('labels.eGDairyProduce')}
      />

      {/* Quantity + Unit (inline) */}
      <FieldRow>
        <Controller
          control={control}
          name="quantityInput"
          render={({ field: { value, onChange, ref } }) => (
            <EditableCounter
              ref={ref}
              label={t('labels.quantity')}
              required
              error={errors.quantityInput?.message}
              value={value}
              onChangeText={onChange}
              placeholder="1"
              testID={formTestIDs.quantityInput}
            />
          )}
        />
        <UnitAutocompleteField
          variant="modal"
          label={t('labels.unit')}
          value={unit}
          onChangeText={text => setFieldValue('unit', text)}
          onUnitSelected={handleUnitSelect}
          placeholder={t('labels.pcsKgEtc')}
          testID={formTestIDs.unitPicker}
        />
      </FieldRow>

      {/* Net weight + its unit (inline) */}
      <FieldRow>
        <FormInput
          label={t('labels.netWeight')}
          value={netWeight}
          onChangeText={text => setFieldValue('netWeight', text)}
          // The all-or-nothing rule reports on BOTH halves of the pair. Only
          // the unit half was rendered, so picking a unit with no weight left
          // Save refusing with nothing on screen to explain it.
          error={errors.netWeight?.message}
          placeholder={t('shoppingListScreens.netWeightPlaceholder')}
          keyboardType="decimal-pad"
          testID={formTestIDs.netWeightInput}
        />
        <Controller
          control={control}
          name="netWeightUnit"
          render={({ field: { value, onChange } }) => (
            <UnitAutocompleteField
              variant="modal"
              label={t('labels.weightUnit')}
              error={errors.netWeightUnit?.message}
              value={value}
              onChangeText={onChange}
              onUnitSelected={handleNetWeightUnitSelect}
              placeholder={t('labels.pcsKgEtc')}
              testID={formTestIDs.netWeightUnitPicker}
            />
          )}
        />
      </FieldRow>

      {showPrices ? (
        <FormInput
          testID={formTestIDs.priceInput}
          label={t('shoppingListScreens.estimatedPrice')}
          value={estimatedPrice}
          onChangeText={text => setFieldValue('estimatedPrice', text)}
          placeholder={localizeNumericHint(
            t('shoppingListScreens.estimatedPricePlaceholder'),
          )}
          keyboardType="decimal-pad"
          error={errors.estimatedPrice?.message}
        />
      ) : null}

      {/* Priority */}
      <SegmentedControl
        label={t('shoppingListScreens.priority')}
        options={PRIORITY_OPTIONS}
        value={priorityOptionOf(priority) ?? 'low'}
        onChange={option => setFieldValue('priority', priorityValueOf(option))}
        formatLabel={option => t(priorityLabelKey(option))}
      />

      {/* Preferred Store */}
      <StoreAutocompleteField
        variant="modal"
        label={t('shoppingListScreens.store')}
        value={storeName}
        onChangeText={text => setFieldValue('storeName', text)}
        onStoreSelected={id => setFieldValue('storeId', id)}
        placeholder={t('shoppingListScreens.storePlaceholder')}
        helperText={t('labels.storeSelectHint')}
      />

      {/* Notes Field */}
      <FormInput
        label={t('labels.notes')}
        value={notes}
        onChangeText={text => setFieldValue('notes', text)}
        placeholder={t('shoppingListScreens.notesPlaceholder')}
        multiline
        numberOfLines={3}
        maxLength={MAX_SHOPPING_NOTE_LENGTH}
        error={errors.notes?.message}
      />
    </FormScreen>
  );
};

export const AddEditItem: typeof AddEditItemContent = props => {
  const { t } = useTranslation('shoppingList');
  const { goBack } = useAppNavigation();
  const isEdit = !!props.route.params.itemId;
  return (
    <HeldDataGate
      header={{
        title: isEdit ? t('labels.editItem') : t('labels.addItem'),
        back: goBack,
      }}
      testID={
        isEdit
          ? shoppingListTestIDs.editItemForm.screen
          : shoppingListTestIDs.addItemForm.screen
      }
    >
      <AddEditItemContent {...props} />
    </HeldDataGate>
  );
};
