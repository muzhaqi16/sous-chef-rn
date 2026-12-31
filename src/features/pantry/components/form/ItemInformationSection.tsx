import React from 'react';
import { useTranslation } from '#i18n';
import { View } from 'react-native';
import type { Control, FieldErrors } from 'react-hook-form';
import { StyleSheet } from 'react-native-unistyles';
import type { FieldDef } from '#components/molecules/DynamicFormFields';
import { DynamicFormFields } from '#components/molecules/DynamicFormFields';
import { FormInput } from '#components/atoms/FormInput';
import type { PantryItemFormValues } from '#features/pantry/utils/pantryItemFormConfig';
import { SectionHeader } from '#components/atoms/SectionHeader';

type SuggestedBrand = {
  id: string;
  name: string;
};

interface ItemInformationSectionProps {
  control: Control<PantryItemFormValues>;
  errors: FieldErrors<PantryItemFormValues>;
  suggestedBrands?: SuggestedBrand[];
  onBrandSelected?: (brandId: string | null) => void;
}

export const ItemInformationSection: React.FC<ItemInformationSectionProps> = ({
  control,
  errors,
  suggestedBrands,
  onBrandSelected,
}) => {
  const { t } = useTranslation('pantry');
  const getFields = (): FieldDef<PantryItemFormValues>[] => {
    return [
      {
        name: 'itemName',
        label: t('labels.itemName'),
        placeholder: t('itemForm.placeholderItemName'),
        component: FormInput,
      },
      {
        name: 'brand',
        label: t('itemForm.brandOptional'),
        placeholder: t('itemForm.placeholderBrand'),
        component: 'brandAutocomplete',
        props: { suggestedBrands, onBrandSelected },
      },
    ];
  };

  return (
    <View style={styles.section}>
      <SectionHeader style={styles.sectionTitle}>
        {t('itemForm.itemInformation')}
      </SectionHeader>
      <DynamicFormFields
        fields={getFields()}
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
