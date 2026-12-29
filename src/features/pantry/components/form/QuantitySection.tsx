import React, { useState } from 'react';
import { useTranslation } from '#i18n';
import { View } from 'react-native';
import type { Control } from 'react-hook-form';
import { Controller } from 'react-hook-form';
import { StyleSheet } from 'react-native-unistyles';
import { FormInput } from '#components/atoms/FormInput';
import { Reveal } from '#components/atoms/Reveal';
import { TextLink } from '#components/atoms/TextLink';
import { FractionInput } from '#components/molecules/FractionInput';
import { UnitAutocompleteField } from '#features/catalog/ui/autocomplete/UnitAutocompleteField';
import { FieldRow } from '#components/atoms/FieldRow';
import type { Unit } from '#domain/reference';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { unitLabel } from '#utils/formatQuantity';
import { FixCountSheet } from '../modals/FixCountSheet';
import type { PantryItemFormValues } from './pantryItemFormConfig';
import { SectionHeader } from '#components/atoms/SectionHeader';

interface QuantitySectionProps {
  control: Control<PantryItemFormValues>;
  pantryItemId: string;
  /** The unit the stock is moving to, which asks how many there are in it. */
  movesTo: Pick<Unit, 'name' | 'symbol'> | null;
  onUnitSelected: (unitId: string | null) => void;
}

export const QuantitySection: React.FC<QuantitySectionProps> = ({
  control,
  pantryItemId,
  movesTo,
  onUnitSelected,
}) => {
  const { t } = useTranslation('pantry');
  const [fixingCount, setFixingCount] = useState(false);
  // Named through the close, so the label doesn't change as it slides shut.
  const [asked, setAsked] = useState(movesTo);
  if (movesTo && movesTo !== asked) setAsked(movesTo);
  return (
    <View style={styles.section}>
      <SectionHeader style={styles.sectionTitle}>
        {t('itemForm.quantityStock')}
      </SectionHeader>

      {/* Each field reads its own `fieldState`: a save's `setError` updates the
          form's `errors` in place, which re-renders nothing that took it as a prop. */}
      {/* No gap: the amount asked for brings its own space as it opens. */}
      <View>
        <Controller
          control={control}
          name="unit"
          render={({ field: { onChange, value }, fieldState }) => (
            <UnitAutocompleteField
              variant="modal"
              label={t('labels.unit')}
              value={value || ''}
              onChangeText={onChange}
              placeholder={t('labels.pcsDozen')}
              onUnitSelected={onUnitSelected}
              error={fieldState.error?.message}
              testID={pantryTestIDs.editItemUnitPicker}
            />
          )}
        />
        <Reveal open={movesTo !== null}>
          <View style={styles.revealed}>
            <Controller
              control={control}
              name="quantityInput"
              render={({ field: { onChange, value, ref }, fieldState }) => (
                <FractionInput
                  ref={ref}
                  label={t('stockCount.howMany', {
                    unit: unitLabel(asked, { form: 'name', quantity: 2 }),
                  })}
                  value={value ?? ''}
                  onChangeText={onChange}
                  error={fieldState.error?.message}
                  testID={pantryTestIDs.editItemQuantityInput}
                />
              )}
            />
          </View>
        </Reveal>
      </View>
      <View style={styles.linkRow}>
        <TextLink
          label={t('stockCount.title')}
          onPress={() => setFixingCount(true)}
          testID={pantryTestIDs.itemCountButton}
        />
      </View>

      {/* Low Stock Settings */}
      <FieldRow>
        <Controller
          control={control}
          name="minQuantity"
          render={({ field: { onChange, onBlur, value, ref }, fieldState }) => (
            <FormInput
              ref={ref}
              label={t('labels.alertWhenBelow')}
              value={value?.toString() ?? ''}
              onChangeText={onChange}
              onBlur={onBlur}
              placeholder={t('labels.eG2')}
              keyboardType="decimal-pad"
              error={fieldState.error?.message}
            />
          )}
        />
        <Controller
          control={control}
          name="restockQuantity"
          render={({ field: { onChange, onBlur, value, ref }, fieldState }) => (
            <FormInput
              ref={ref}
              label={t('labels.restockTo')}
              value={value?.toString() ?? ''}
              onChangeText={onChange}
              onBlur={onBlur}
              placeholder={t('labels.eG6')}
              keyboardType="decimal-pad"
              error={fieldState.error?.message}
            />
          )}
        />
      </FieldRow>

      <FixCountSheet
        visible={fixingCount}
        pantryItemId={pantryItemId}
        onClose={() => setFixingCount(false)}
      />
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  section: {
    gap: theme.layout.stackGap,
  },
  revealed: {
    paddingTop: theme.layout.stackGap,
  },
  // A row, so the link keeps its own width rather than the column's.
  linkRow: {
    flexDirection: 'row',
  },
  sectionTitle: {
    paddingBottom: theme.spacing.sm,
    borderBottomWidth: theme.borderWidth.hairline,
    borderBottomColor: theme.colors.border,
  },
}));
