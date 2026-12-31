import React from 'react';
import { IconButton } from '#components/atoms/IconButton';
import { useTranslation } from '#i18n';
import type { CreateItemFormData } from '#features/catalog/utils/itemValidation';
import {
  DIMENSION_CHOICES,
  type ItemFormField,
} from '#features/catalog/utils/addItemFormConfig';
import { ITEM_TYPES } from '#domain/items/createItemMapping';
import { STORAGE_STATES } from '#entities/pantryItem/domain/pantryItem';
import { FormInput } from '#components/atoms/FormInput';
import { FormTextArea } from '#components/atoms/FormTextArea';
import { FormNumberInput } from '#features/catalog/components/FormNumberInput';
import { FormSelect } from '#components/molecules/FormSelect';
import { FormCheckbox } from '#components/molecules/FormCheckbox';
import type { FieldDef } from '#components/molecules/DynamicFormFields';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { tagFieldList, tagFieldText } from '#utils/validation/common';
import type { Translate } from '#i18n/types';

const ScanUpcButton: React.FC<{ onPress: () => void }> = ({ onPress }) => {
  const { t } = useTranslation('catalog');

  return (
    <IconButton
      name="barcode-outline"
      size="md"
      tone="primary"
      onPress={onPress}
      accessibilityLabel={t('addItemForm.scanUpcA11y')}
      accessibilityRole="button"
    />
  );
};

/** How the phone draws each field the item form asks for. */
export const buildFields = (
  t: Translate<'catalog'>,
  onBrandSelected: (id: string | null) => void,
  onStoreSelected: (id: string | null) => void,
  onScanUpc: (() => void) | undefined,
): Record<ItemFormField, FieldDef<CreateItemFormData>> => {
  const nameField: FieldDef<CreateItemFormData> = {
    name: 'name',
    label: t('labels.itemName'),
    placeholder: t('addItemForm.fields.name.placeholder'),
    component: FormInput,
    props: { autoCapitalize: 'words', required: true },
  };
  const descriptionField: FieldDef<CreateItemFormData> = {
    name: 'description',
    label: t('labels.description'),
    placeholder: t('addItemForm.fields.description.placeholder'),
    component: FormTextArea,
    props: { numberOfLines: 3 },
  };
  const vendorField: FieldDef<CreateItemFormData> = {
    name: 'vendor',
    label: t('addItemForm.fields.vendor.label'),
    placeholder: t('addItemForm.fields.vendor.placeholder'),
    component: 'brandAutocomplete',
    props: {
      componentType: 'autocomplete',
      onBrandSelected,
    },
  };

  const typeField: FieldDef<CreateItemFormData> = {
    name: 'type',
    label: t('addItemForm.fields.type.label'),
    component: FormSelect,
    props: { componentType: 'select' },
    options: ITEM_TYPES.map(type => ({
      label: t(`itemType.${type}`),
      value: type,
    })),
  };
  const upcField: FieldDef<CreateItemFormData> = {
    name: 'upc',
    label: t('addItemForm.fields.upc.label'),
    placeholder: t('addItemForm.fields.upc.placeholder'),
    component: FormInput,
    props: {
      keyboardType: 'numeric',
      trailing: onScanUpc ? <ScanUpcButton onPress={onScanUpc} /> : undefined,
    },
  };
  const skuField: FieldDef<CreateItemFormData> = {
    name: 'sku',
    label: t('labels.sku'),
    placeholder: t('addItemForm.fields.sku.placeholder'),
    component: FormInput,
  };
  const storeField: FieldDef<CreateItemFormData> = {
    name: 'storeName',
    label: t('addItemForm.fields.store.label'),
    placeholder: t('addItemForm.fields.store.placeholder'),
    component: 'storeAutocomplete',
    props: {
      componentType: 'autocomplete',
      onStoreSelected,
    },
  };

  const storageStateField: FieldDef<CreateItemFormData> = {
    name: 'storageState',
    label: t('labels.storageState'),
    component: FormSelect,
    props: { componentType: 'select' },
    options: STORAGE_STATES.map(state => ({
      label: t(`storageState.${state}`),
      value: state,
    })),
  };
  const shelfLifeField: FieldDef<CreateItemFormData> = {
    name: 'shelfLifeDays',
    label: t('addItemForm.fields.shelfLife.label'),
    placeholder: t('addItemForm.fields.shelfLife.placeholder'),
    component: FormNumberInput,
    props: { componentType: 'number', keyboardType: 'numeric' },
  };
  const shelfLifeOpenedField: FieldDef<CreateItemFormData> = {
    name: 'shelfLifeOpenedDays',
    label: t('addItemForm.fields.shelfLifeOpened.label'),
    placeholder: t('addItemForm.fields.shelfLifeOpened.placeholder'),
    component: FormNumberInput,
    props: { componentType: 'number', keyboardType: 'numeric' },
  };
  const baseDimensionField: FieldDef<CreateItemFormData> = {
    name: 'baseDimension',
    label: t('addItemForm.fields.baseDimension.label'),
    component: FormSelect,
    props: { componentType: 'select' },
    options: [
      { label: t('baseDimension.none'), value: '' },
      ...DIMENSION_CHOICES.map(dimension => ({
        label: t(`baseDimension.${dimension}`),
        value: dimension,
      })),
    ],
  };

  const tagsField: FieldDef<CreateItemFormData> = {
    name: 'tags',
    label: t('labels.tags'),
    placeholder: t('addItemForm.fields.tags.placeholder'),
    component: FormTextArea,
    props: { numberOfLines: 2 },
    renderValue: tagFieldText,
    transformValue: tagFieldList,
    transformOnBlur: true,
  };
  const foodStampField: FieldDef<CreateItemFormData> = {
    name: 'isFoodStampItem',
    label: t('addItemForm.fields.foodStamp.label'),
    component: FormCheckbox,
    props: { componentType: 'checkbox' },
  };
  const fsaField: FieldDef<CreateItemFormData> = {
    name: 'isFsaEligible',
    label: t('addItemForm.fields.fsa.label'),
    component: FormCheckbox,
    props: { componentType: 'checkbox' },
  };
  const editReasonField: FieldDef<CreateItemFormData> = {
    name: 'editReason',
    label: t('addItemForm.fields.editNote.label'),
    placeholder: t('addItemForm.fields.editNote.placeholder'),
    component: FormTextArea,
    props: { numberOfLines: 3, required: true },
    testID: catalogTestIDs.addItemFormEditNoteInput,
  };

  return {
    name: nameField,
    description: descriptionField,
    vendor: vendorField,
    type: typeField,
    upc: upcField,
    sku: skuField,
    storeName: storeField,
    storageState: storageStateField,
    shelfLifeDays: shelfLifeField,
    shelfLifeOpenedDays: shelfLifeOpenedField,
    baseDimension: baseDimensionField,
    tags: tagsField,
    isFoodStampItem: foodStampField,
    isFsaEligible: fsaField,
    editReason: editReasonField,
  };
};
