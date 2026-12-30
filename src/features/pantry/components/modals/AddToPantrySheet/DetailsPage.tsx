import { pantryTestIDs } from '#features/pantry/testIDs';
import React from 'react';
import { Controller, type Control } from 'react-hook-form';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { detailsPageBaseStyles } from './detailsPageStyles';
import { BottomSheetFormScrollView } from '#components/atoms/BottomSheetFormScrollView';
import { AmountInput } from '#components/molecules/AmountInput';
import { UnitAutocompleteField } from '#features/catalog/ui/autocomplete/UnitAutocompleteField';
import { DropdownStack } from '#components/atoms/DropdownStack';
import { PackageContentsFields } from '#features/catalog/ui/PackageContentsFields';
import type { UnitType } from '#domain/measure';
import type { AmountUnit } from '#domain/partLevels';
import type { AddPantryItemFormData } from '#features/pantry/types';

export interface DetailsPageProps {
  /** Each input hands its `ref` over, so a failed submit focuses the first in error. */
  control: Control<AddPantryItemFormData>;
  unit: string;
  /** The unit the field names, where the device holds it. */
  unitInfo: AmountUnit | null;
  setUnit: (value: string) => void;
  handleUnitSelected: (
    id: string | null,
    name: string | null,
    type?: UnitType | null,
  ) => void;
  /** A measure holds nothing, so "each holds" is not offered for it. */
  holdsContents: boolean;
  /** What each holds is stated: only whole ones can be added. */
  isSized: boolean;
  sizeUnit: string;
  setSizeUnit: (value: string) => void;
  handleSizeUnitSelected: (
    id: string | null,
    name: string | null,
    type?: UnitType | null,
  ) => void;
  insets: { bottom: number };
}

export const DetailsPage: React.FC<DetailsPageProps> = ({
  control,
  unit,
  unitInfo,
  setUnit,
  handleUnitSelected,
  holdsContents,
  isSized,
  sizeUnit,
  setSizeUnit,
  handleSizeUnitSelected,
  insets,
}) => {
  const { t } = useTranslation('pantry');
  return (
    <BottomSheetFormScrollView
      key="details"
      style={styles.page}
      contentContainerStyle={[
        styles.pageContent,
        { paddingBottom: insets.bottom + 20 },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <DropdownStack>
        <Controller
          control={control}
          name="quantityInput"
          render={({ field: quantity, fieldState: quantityState }) => (
            <AmountInput
              ref={quantity.ref}
              label={t('labels.quantity')}
              required
              error={quantityState.error?.message}
              value={quantity.value}
              onChangeText={quantity.onChange}
              testID={pantryTestIDs.addDetailsQuantityInput}
              unit={unitInfo}
              wholeOne={isSized ? 1 : null}
              unitField={
                // The unit's rule reports on its id, whose input this is.
                <Controller
                  control={control}
                  name="unitId"
                  render={({ field: { ref }, fieldState }) => (
                    <UnitAutocompleteField
                      variant="inline"
                      chaining={{ inputRef: ref }}
                      label={t('labels.unit')}
                      value={unit}
                      onChangeText={setUnit}
                      onUnitSelected={handleUnitSelected}
                      placeholder={t('labels.pcsDozen')}
                      error={fieldState.error?.message}
                      testID={pantryTestIDs.addDetailsUnitPicker}
                    />
                  )}
                />
              }
            />
          )}
        />
        {holdsContents ? (
          <Controller
            control={control}
            name="sizeInput"
            // Whole packages and the size's unit are asked for only with a size.
            rules={{ deps: ['quantityInput', 'sizeUnitId'] }}
            render={({ field: size, fieldState: sizeState }) => (
              <Controller
                control={control}
                name="sizeUnitId"
                render={({ field: { ref }, fieldState: unitState }) => (
                  <PackageContentsFields
                    variant="inline"
                    // The page ends here, with no room to scroll the list into.
                    reserveDropdownSpace
                    sizeRef={size.ref}
                    unitRef={ref}
                    size={size.value}
                    onSizeChange={size.onChange}
                    sizeError={sizeState.error?.message}
                    unit={sizeUnit}
                    onUnitChange={setSizeUnit}
                    onUnitSelected={handleSizeUnitSelected}
                    unitError={unitState.error?.message}
                    sizeTestID={pantryTestIDs.addDetailsSizeInput}
                    unitTestID={pantryTestIDs.addDetailsSizeUnitPicker}
                  />
                )}
              />
            )}
          />
        ) : null}
      </DropdownStack>
    </BottomSheetFormScrollView>
  );
};

const styles = StyleSheet.create(theme => ({
  ...detailsPageBaseStyles(theme),
}));
