import { pantryTestIDs } from '#features/pantry/testIDs';
import React from 'react';
import {
  Controller,
  type Control,
  type UseFormSetFocus,
} from 'react-hook-form';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { detailsPageBaseStyles } from './detailsPageStyles';
import { BottomSheetFormScrollView } from '#components/atoms/BottomSheetFormScrollView';
import { DropdownStack } from '#components/atoms/DropdownStack';
import { FormInput } from '#components/atoms/FormInput';
import { BrandAutocompleteField } from '#features/catalog/ui/autocomplete/BrandAutocompleteField';
import { CategoryAutocompleteField } from '#features/catalog/ui/autocomplete/CategoryAutocompleteField';
import { useExpiryPlaceholder } from '#features/catalog/ui/useExpiryPlaceholder';
import { DatePickerField } from '#components/molecules/DatePickerField';
import { SegmentedControl } from '#components/molecules/SegmentedControl';
import {
  STORAGE_STATES,
  type StorageState,
} from '#entities/pantryItem/domain/pantryItem';
import type { AddPantryItemFormData } from '#features/pantry/types';

export interface MainDetailsPageProps {
  /**
   * The name, brand and category render through it, so react-hook-form holds
   * their inputs: a failed submit focuses the first one in error.
   */
  control: Control<AddPantryItemFormData>;
  /** Moves the return key on to the next field, by name. */
  setFocus: UseFormSetFocus<AddPantryItemFormData>;
  suggestedBrands?: { id: string; name: string }[];
  handleBrandSelected?: (
    brandId: string | null,
    brandName: string | null,
  ) => void;
  expirationDate: Date | null;
  setExpirationDate: (value: Date | null) => void;
  storageState: StorageState;
  setStorageState: (value: StorageState) => void;
  insets: { bottom: number };
}

export const MainDetailsPage: React.FC<MainDetailsPageProps> = ({
  control,
  setFocus,
  suggestedBrands,
  handleBrandSelected,
  expirationDate,
  setExpirationDate,
  storageState,
  setStorageState,
  insets,
}) => {
  const { t } = useTranslation('pantry');
  const expiryPlaceholder = useExpiryPlaceholder();
  // Keyed off the enum like every other StorageState picker, so `NONE` — which
  // `STORAGE_STATES` puts in this list — gets a label instead of
  // falling through to the raw "NONE". The composed key is a `TranslationKey`,
  // so typecheck fails if codegen adds a member this namespace lacks.
  const formatStorageStateLabel = (state: StorageState) =>
    t(`storageState.${state}`);
  return (
    <BottomSheetFormScrollView
      key="main"
      style={styles.page}
      contentContainerStyle={[
        styles.pageContent,
        { paddingBottom: insets.bottom + 20 },
      ]}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      {/* Item Name. Return moves through name, brand and category. */}
      <Controller
        control={control}
        name="itemName"
        render={({ field: { value, onChange, ref }, fieldState }) => (
          <FormInput
            label={t('labels.itemName')}
            required
            error={fieldState.error?.message}
            ref={ref}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => setFocus('brand')}
            value={value}
            onChangeText={onChange}
            placeholder={t('addToPantry.itemNamePlaceholder')}
            autoCapitalize="words"
            testID={pantryTestIDs.addDetailsNameInput}
          />
        )}
      />

      <DropdownStack>
        {/* Brand */}
        <Controller
          control={control}
          name="brand"
          render={({ field: { value, onChange, ref } }) => (
            <BrandAutocompleteField
              variant="inline"
              label={t('labels.brand')}
              value={value}
              onChangeText={onChange}
              placeholder={t('addToPantry.brandPlaceholder')}
              suggestedBrands={suggestedBrands}
              onBrandSelected={handleBrandSelected}
              chaining={{
                inputRef: ref,
                returnKeyType: 'next',
                onSubmitEditing: () => setFocus('category'),
              }}
            />
          )}
        />

        {/* Category */}
        <Controller
          control={control}
          name="category"
          render={({ field: { value, onChange, ref }, fieldState }) => (
            <CategoryAutocompleteField
              variant="inline"
              label={t('labels.category')}
              value={value}
              onChangeText={onChange}
              placeholder={t('labels.eGDairyProduce')}
              error={fieldState.error?.message}
              chaining={{ inputRef: ref, returnKeyType: 'done' }}
            />
          )}
        />

        {/* Expiration Date */}
        <DatePickerField
          label={t('labels.expirationDate')}
          value={expirationDate}
          onChange={setExpirationDate}
          placeholder={expiryPlaceholder}
          minimumDate={new Date()}
        />

        {/* Storage State */}
        <SegmentedControl
          label={t('labels.storage')}
          options={STORAGE_STATES}
          value={storageState}
          onChange={setStorageState}
          formatLabel={formatStorageStateLabel}
        />
      </DropdownStack>
    </BottomSheetFormScrollView>
  );
};

const styles = StyleSheet.create(theme => ({
  ...detailsPageBaseStyles(theme),
}));
