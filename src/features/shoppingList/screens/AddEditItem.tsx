import React from 'react';
import { useTranslation } from '#i18n';
import { useSaveShoppingListItem } from '#features/shoppingList/hooks/useSaveShoppingListItem';
import { FormScreen } from '#components/templates/FormScreen';
import { SubScreen } from '#components/templates/SubScreen';
import { DataStateView } from '#components/organisms/DataStateView';
import { FormInput } from '#components/atoms/FormInput';
import { ItemAutocompleteField } from '#features/catalog/ui/autocomplete/ItemAutocompleteField';
import { UnitAutocompleteField } from '#features/catalog/ui/autocomplete/UnitAutocompleteField';
import { CategoryAutocompleteField } from '#features/catalog/ui/autocomplete/CategoryAutocompleteField';
import { BrandAutocompleteField } from '#features/catalog/ui/autocomplete/BrandAutocompleteField';
import { StoreAutocompleteField } from '#features/catalog/ui/autocomplete/StoreAutocompleteField';
import { AmountInput } from '#components/molecules/AmountInput';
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
import { useShoppingListItemForm } from '#features/shoppingList/hooks/useShoppingListItemForm';
import { localizeNumericHint } from '#utils/formatters/number';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { unitLabel } from '#utils/formatQuantity';
import { MAX_SHOPPING_NOTE_LENGTH } from '#features/shoppingList/domain/noteLimit';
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
  const navigation = useAppNavigation();
  const { listId, itemId } = route.params;
  // Extract initialItemName (only present when navigating from AddItem route)
  const initialItemName =
    'initialItemName' in route.params
      ? route.params.initialItemName
      : undefined;
  const isEdit = !!itemId;

  const form = useShoppingListItemForm(
    // A name carried in is where the form starts, not what was typed here.
    !isEdit && initialItemName ? { itemName: initialItemName } : undefined,
  );
  const {
    control,
    errors,
    values: { unit, category, priority, storeName, brand },
    amountUnit,
    setFieldValue,
    selectNetWeightUnit,
  } = form;
  const { unsavedChanges, leave } = useFormScreenExit(form.hasDirtyFields);
  const { save, saving, showPrices, itemState, retryItem } =
    useSaveShoppingListItem({ listId, itemId, form, onDone: leave });

  // Handle unit selection from autocomplete
  const handleUnitSelect = (unitId: string | null) => {
    setFieldValue('selectedUnitId', unitId);
  };

  // The field hands a picked brand's name over as text; this keeps its id,
  // cleared again when the name is typed instead.
  const handleBrandSelect = (id: string | null) => {
    setFieldValue('brandId', id);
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
      onSave={() => form.submit(save)}
      loading={saving || form.isAdopting}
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
      <Controller
        control={control}
        name="quantityInput"
        render={({ field: { value, onChange, ref } }) => (
          <AmountInput
            ref={ref}
            label={t('labels.quantity')}
            required
            error={errors.quantityInput?.message}
            value={value}
            onChangeText={onChange}
            testID={formTestIDs.quantityInput}
            unit={amountUnit}
            unitField={
              <UnitAutocompleteField
                variant="modal"
                label={t('labels.unit')}
                value={unit}
                onChangeText={text => setFieldValue('unit', text)}
                onUnitSelected={handleUnitSelect}
                placeholder={t('labels.pcsKgEtc')}
                testID={formTestIDs.unitPicker}
              />
            }
          />
        )}
      />

      {/* Net weight + its unit (inline) */}
      <FieldRow>
        <Controller
          control={control}
          name="netWeight"
          // The all-or-nothing rule reports on the unit too.
          rules={{ deps: ['netWeightUnit'] }}
          render={({ field: { value, onChange, ref } }) => (
            <FormInput
              ref={ref}
              label={t('labels.netWeight')}
              value={value}
              onChangeText={onChange}
              error={errors.netWeight?.message}
              placeholder={t('shoppingListScreens.netWeightPlaceholder')}
              keyboardType="decimal-pad"
              testID={formTestIDs.netWeightInput}
            />
          )}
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
              onUnitSelected={selectNetWeightUnit}
              placeholder={t('labels.pcsKgEtc')}
              testID={formTestIDs.netWeightUnitPicker}
            />
          )}
        />
      </FieldRow>

      {showPrices ? (
        <Controller
          control={control}
          name="estimatedPrice"
          render={({ field: { value, onChange, ref } }) => (
            <FormInput
              ref={ref}
              testID={formTestIDs.priceInput}
              label={t('shoppingListScreens.estimatedPrice')}
              value={value}
              onChangeText={onChange}
              placeholder={localizeNumericHint(
                t('shoppingListScreens.estimatedPricePlaceholder'),
              )}
              keyboardType="decimal-pad"
              error={errors.estimatedPrice?.message}
            />
          )}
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
        helperText={t('labels.storeSelectHint')}
      />

      {/* Notes Field */}
      <Controller
        control={control}
        name="notes"
        render={({ field: { value, onChange, ref } }) => (
          <FormInput
            ref={ref}
            label={t('labels.notes')}
            value={value}
            onChangeText={onChange}
            placeholder={t('shoppingListScreens.notesPlaceholder')}
            multiline
            numberOfLines={3}
            maxLength={MAX_SHOPPING_NOTE_LENGTH}
            error={errors.notes?.message}
          />
        )}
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
