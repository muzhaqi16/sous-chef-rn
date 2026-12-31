import React from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import type { Control, FieldErrors } from 'react-hook-form';
import { StyleSheet } from 'react-native-unistyles';
import type { FieldDef } from '#components/molecules/DynamicFormFields';
import { DynamicFormFields } from '#components/molecules/DynamicFormFields';
import { FormTextArea } from '#components/atoms/FormTextArea';
import {
  ChipScrollRow,
  type ChipOption,
} from '#components/molecules/ChipScrollRow';
import { DatePickerField } from '#components/molecules/DatePickerField';
import {
  STORAGE_STATES,
  type ItemCondition,
  type StorageState,
} from '#entities/pantryItem/domain/pantryItem';
import type { StorageLocationOption } from '#features/catalog/hooks/useStorageLocationAutocomplete';
import { FormFieldWrapper } from '#components/atoms/FormFieldWrapper';
import type { PantryItemFormValues } from '#features/pantry/utils/pantryItemFormConfig';
import {
  ITEM_CONDITION_OPTIONS,
  conditionLabelKey,
} from '#features/pantry/utils/itemEnumLabels';
import type { Translate } from '#i18n/types';
import { SectionHeader } from '#components/atoms/SectionHeader';

// A function, not a const: at import time these labels would freeze whichever
// language loaded first.
const getStorageStateOptions = (
  t: Translate<'pantry'>,
): ChipOption<StorageState>[] =>
  STORAGE_STATES.map(state => ({
    key: state,
    label: t(`storageState.${state}`),
  }));

interface StorageDetailsSectionProps {
  control: Control<PantryItemFormValues>;
  errors: FieldErrors<PantryItemFormValues>;
  storageState: StorageState;
  condition: ItemCondition;
  expirationDate?: Date;
  onStorageStateChange: (state: StorageState) => void;
  onConditionChange: (condition: ItemCondition) => void;
  onDateChange: (date: Date | null) => void;
  storageLocations?: readonly StorageLocationOption[];
  onStorageLocationSelected?: (
    locationId: string | null,
    location: StorageLocationOption | null,
  ) => void;
}

export const StorageDetailsSection: React.FC<StorageDetailsSectionProps> = ({
  control,
  errors,
  storageState,
  condition,
  expirationDate,
  onStorageStateChange,
  onConditionChange,
  onDateChange,
  storageLocations = [],
  onStorageLocationSelected,
}) => {
  const { t } = useTranslation('pantry');
  const conditionOptions: ChipOption<ItemCondition>[] =
    ITEM_CONDITION_OPTIONS.map(c => ({
      key: c,
      label: t(conditionLabelKey(c)),
    }));
  const locationFields: FieldDef<PantryItemFormValues>[] = [
    {
      name: 'location',
      label: t('itemForm.location'),
      placeholder: t('itemForm.locationPlaceholder'),
      component: 'storageLocationAutocomplete',
      props: { storageLocations, onStorageLocationSelected },
    },
  ];

  const notesFields: FieldDef<PantryItemFormValues>[] = [
    {
      name: 'notes',
      label: t('itemForm.storageNotes'),
      placeholder: t('labels.anyAdditionalNotes'),
      component: FormTextArea,
      props: { numberOfLines: 3 },
    },
  ];

  return (
    <View style={styles.section}>
      <SectionHeader style={styles.sectionTitle}>
        {t('itemForm.storageDetails')}
      </SectionHeader>

      {/* Storage State - horizontally scrollable pills, matching the
          Storage Locations Type/Temperature selectors. Long options like
          REFRIGERATED scroll off the edge instead of wrapping. */}
      <FormFieldWrapper label={t('labels.storageState')}>
        <ChipScrollRow
          options={getStorageStateOptions(t)}
          selected={storageState}
          onSelect={onStorageStateChange}
          edgeFadeColor="background"
        />
      </FormFieldWrapper>

      {/* Condition */}
      <FormFieldWrapper label={t('labels.condition')}>
        <ChipScrollRow
          options={conditionOptions}
          selected={condition}
          onSelect={onConditionChange}
          edgeFadeColor="background"
        />
      </FormFieldWrapper>

      {/* Location */}
      <DynamicFormFields
        fields={locationFields}
        control={control}
        errors={errors}
      />

      {/* Expiration Date - using reusable DatePickerField molecule */}
      <DatePickerField
        label={t('labels.expirationDate')}
        value={expirationDate ?? null}
        onChange={onDateChange}
        placeholder={t('labels.selectDate')}
        clearable
      />

      {/* Notes */}
      <DynamicFormFields
        fields={notesFields}
        control={control}
        errors={errors}
      />
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  section: {
    gap: theme.layout.stackGap,
  },
  sectionTitle: {
    paddingBottom: theme.spacing.sm,
    borderBottomWidth: theme.borderWidth.hairline,
    borderBottomColor: theme.colors.border,
  },
}));
