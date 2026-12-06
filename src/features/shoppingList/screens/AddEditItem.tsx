import React, { useEffect, useRef, useState } from 'react';
import { alertService } from '#services/alertService';
import { useTranslation } from '#i18n';
import { useShoppingListItemWrites } from '#features/shoppingList/hooks/useShoppingListItemWrites';
import type { ItemSuggestion } from '#graphql/generated/schemaTypes';
import { CategoryType } from '#graphql/generated/schemaTypes';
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
import {
  PRIORITY_OPTIONS,
  priorityValueOf,
  priorityOptionOf,
  priorityLabelKey,
} from '#features/shoppingList/utils/priority';
import type { StaticScreenProps } from '@react-navigation/native';
import { Controller } from 'react-hook-form';
import { reportValidationErrors } from '#utils/validation/common';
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
import { MAX_SHOPPING_NOTE_LENGTH } from '#utils/validation/entryLimits';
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
  const { t } = useTranslation();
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
      itemName,
      quantityInput,
      unit,
      notes,
      category,
      estimatedPrice,
      priority,
      storeId,
      storeName,
      brand,
      brandId,
      netWeight,
      netWeightUnit,
      netWeightUnitId,
    },
    setFieldValue,
    setFromItem,
    buildUnitInput,
    buildDirtyInput,
    parseNetWeightInput,
    parseQuantityInput,
    hasDirtyFields,
  } = useShoppingListItemForm();
  const [saving, setSaving] = useState(false);

  // Store version for optimistic concurrency control (strict version checking)
  const itemVersionRef = useRef<number | undefined>(undefined);

  const { itemData, itemState, retryItem, createItem, updateItem } =
    useShoppingListItemWrites(listId, isEdit ? itemId : undefined);

  // Seeded once per item: the save's own cache write and a refusal's refetch
  // both re-deliver `itemData`, and re-seeding would drop what the user typed.
  const seededItemIdRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!itemData) return;
    itemVersionRef.current = itemData.version;
    if (seededItemIdRef.current === itemData.id) return;
    seededItemIdRef.current = itemData.id;
    setFromItem(itemData);
  }, [itemData, setFromItem]);

  // Pre-populate item name when adding new item with initial value
  useEffect(() => {
    if (!isEdit && initialItemName) {
      setFieldValue('itemName', initialItemName);
    }
  }, [isEdit, initialItemName, setFieldValue]);

  // The field has handed over the picked name; its unit and category follow.
  const handleItemSelect = (item: ItemSuggestion) => {
    const seededUnit = unitLabel(item.defaultUnit);
    if (seededUnit) setFieldValue('unit', seededUnit);
    if (item.defaultUnit?.id) {
      setFieldValue('selectedUnitId', item.defaultUnit.id);
    }
    if (item.category?.name) {
      setFieldValue('category', item.category.name);
    }
  };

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

  // Wrapped in `handleSubmit` at the call site, not here: this reads
  // `itemVersionRef.current`, and calling `handleSubmit` during render makes
  // that a render-time ref read (react-hooks/refs).
  const handleSave = () => {
    // Skip mutation if no fields changed (edit mode only)
    if (isEdit && !hasDirtyFields) {
      navigation.goBack();
      return;
    }

    void executeWithLoadingState(
      async () => {
        const unitData = buildUnitInput();

        if (isEdit) {
          // The server requires the version for the optimistic-concurrency
          // check; the form shows no Save until the item has loaded.
          const itemVersion = itemVersionRef.current;
          if (itemVersion == null) return;

          // Only send changed fields - sends raw quantityInput string
          const input = buildDirtyInput(currency);
          // A version conflict offers Refresh: leaving lets the list refetch.
          const updated = await updateItem(
            {
              ...input,
              id: itemId,
              // Strict version checking (optimistic concurrency control).
              version: itemVersion,
            },
            { brand, store: storeName, netWeightUnit },
            () => navigation.goBack(),
          );
          if (updated) navigation.goBack();
          return;
        }

        const netWeightValue = parseNetWeightInput();
        const brandName = brand.trim();
        // API text: a comma device's "2,2" is refused as sent.
        const apiQuantityText = normalizeNumericTextForApi(quantityInput);

        const created = await createItem(
          {
            itemName,
            quantity: parseQuantityInput() ?? 1,
            quantityInput: apiQuantityText,
            unitName: unit || null,
            category: category || null,
            unitId: unitData.unit?.id ?? undefined,
          },
          {
            item: typedItemRef(itemName),
            // FlexibleQuantity text: "1/3", "1 1/4", "0.5".
            quantity: apiQuantityText,
            ...unitData,
            notes,
            category,
            ...(showPrices &&
              estimatedPrice && {
                pricing: {
                  estimatedPrice: {
                    amount: parseDecimalInput(estimatedPrice),
                    currencyCode: currency,
                  },
                },
              }),
            // Always sent (0/1/2) so "low" persists, and so an edit can lower
            // priority back to it.
            priority,
            ...(storeId && { storePrefs: { preferredStoreId: storeId } }),
            brand: refByIdOrName(brandId, brandName),
            // Both or neither: the schema refuses a weight without a resolved
            // unit id, so reaching here with one and not the other cannot happen.
            ...(netWeightValue !== undefined &&
              netWeightUnitId && {
                netWeight: { netWeight: netWeightValue, netWeightUnitId },
              }),
          },
        );

        // A refused create is reverted and alerted by the hook; a created or
        // queued one is in the cache, so the form can close.
        if (created) navigation.goBack();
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
      // Wrapped in an arrow so the whole submit — including this body's read
      // of `itemVersionRef.current` — happens on press, not during render.
      onSave={() => {
        void handleSubmit(handleSave, reportValidationErrors)();
      }}
      loading={saving}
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
              onSelectItem={handleItemSelect}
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
        categoryType={CategoryType.General}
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
  const { t } = useTranslation();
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
