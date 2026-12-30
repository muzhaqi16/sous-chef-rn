import { pantryTestIDs } from '#features/pantry/testIDs';
import React from 'react';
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

export interface DetailsPageProps {
  quantityInput: string;
  setQuantityInput: (value: string) => void;
  /** Validation message for the quantity field. */
  quantityError?: string;
  unit: string;
  /** The unit the field names, where the device holds it. */
  unitInfo: AmountUnit | null;
  setUnit: (value: string) => void;
  unitError?: string;
  handleUnitSelected: (
    id: string | null,
    name: string | null,
    type?: UnitType | null,
  ) => void;
  /** A measure holds nothing, so "each holds" is not offered for it. */
  holdsContents: boolean;
  /** What each holds is stated: only whole ones can be added. */
  isSized: boolean;
  sizeInput: string;
  setSizeInput: (value: string) => void;
  sizeError?: string;
  sizeUnit: string;
  setSizeUnit: (value: string) => void;
  handleSizeUnitSelected: (
    id: string | null,
    name: string | null,
    type?: UnitType | null,
  ) => void;
  sizeUnitError?: string;
  insets: { bottom: number };
}

export const DetailsPage: React.FC<DetailsPageProps> = ({
  quantityInput,
  setQuantityInput,
  quantityError,
  unit,
  unitInfo,
  setUnit,
  unitError,
  handleUnitSelected,
  holdsContents,
  isSized,
  sizeInput,
  setSizeInput,
  sizeError,
  sizeUnit,
  setSizeUnit,
  handleSizeUnitSelected,
  sizeUnitError,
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
        <AmountInput
          label={t('labels.quantity')}
          required
          error={quantityError}
          value={quantityInput}
          onChangeText={setQuantityInput}
          testID={pantryTestIDs.addDetailsQuantityInput}
          unit={unitInfo}
          wholeOne={isSized ? 1 : null}
          unitField={
            <UnitAutocompleteField
              variant="inline"
              label={t('labels.unit')}
              value={unit}
              onChangeText={setUnit}
              onUnitSelected={handleUnitSelected}
              placeholder={t('labels.pcsDozen')}
              error={unitError}
              testID={pantryTestIDs.addDetailsUnitPicker}
            />
          }
        />
        {holdsContents ? (
          <PackageContentsFields
            variant="inline"
            // The page ends here, with no room to scroll the list into.
            reserveDropdownSpace
            size={sizeInput}
            onSizeChange={setSizeInput}
            sizeError={sizeError}
            unit={sizeUnit}
            onUnitChange={setSizeUnit}
            onUnitSelected={handleSizeUnitSelected}
            unitError={sizeUnitError}
            sizeTestID={pantryTestIDs.addDetailsSizeInput}
            unitTestID={pantryTestIDs.addDetailsSizeUnitPicker}
          />
        ) : null}
      </DropdownStack>
    </BottomSheetFormScrollView>
  );
};

const styles = StyleSheet.create(theme => ({
  ...detailsPageBaseStyles(theme),
}));
