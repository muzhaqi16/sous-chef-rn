import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { ConversionPreview } from '#features/pantry/components/ConversionPreview';
import { FractionQuickSelect } from '#features/pantry/components/FractionQuickSelect';
import {
  formatQuantityForDisplay,
  unitLabel,
  type UnitLabelSource,
} from '#utils/formatQuantity';
import { useTranslation } from '#i18n';
import type { Translate } from '#i18n/types';
import { commonStyles } from '#styles/commonStyles';
import { Text } from '#components/atoms/Text';
import { TextLink } from '#components/atoms/TextLink';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { shownParts } from '#features/pantry/utils/judgeDeduction';
import type { DeductionLevel } from '#features/pantry/utils/deductionLevel';
import type { AmountGivenBy, ShownQuantity } from '#features/pantry/types';
import { PackageLevelSlider } from '#features/pantry/ui/PackageLevelSlider';

interface QuantityInputFeedbackProps {
  /** What is left after the input, as it will read (null = no valid input) */
  remaining: ShownQuantity | null;
  /** What is available, for the "exceeds" message */
  available: ShownQuantity | null;
  /** Unit symbol for quick-select chips (the consumption unit, e.g. "c") */
  consumeUnit: UnitLabelSource;
  /** Whether a converted (non-tracking) unit is selected */
  isConvertedUnit: boolean;
  /** Conversion preview text (e.g. "0.25 c ≈ 0.03 bag") */
  previewText: string | null;
  /** Whether the conversion preview is loading */
  previewLoading: boolean;
  /** Conversion confidence (for approx label) */
  conversionConfidence: number | null;
  /** The level the amount leaves, set in place of the chips; null where none is judged. */
  level: DeductionLevel | null;
  /** Quick-select fraction values */
  commonFractions: readonly number[] | null;
  /** Called with the amount a chip or a level stands for, and which it was */
  onAmountSelect: (value: number, by: AmountGivenBy) => void;
  /** Currently selected fraction value (highlights the chip) */
  selectedFractionValue?: number;
  /** Asks what a package holds, where that would replace an estimate. */
  onEnterSize: (() => void) | null;
}

/**
 * What the amount above it comes to: what remains and any conversion, with the
 * level of the package it leaves, or the unit's usual fractions, to pick it by.
 */
export const QuantityInputFeedback: React.FC<QuantityInputFeedbackProps> = ({
  remaining,
  available,
  isConvertedUnit,
  previewText,
  previewLoading,
  conversionConfidence,
  consumeUnit,
  level,
  commonFractions,
  onAmountSelect,
  selectedFractionValue,
  onEnterSize,
}) => {
  const { t } = useTranslation('pantry');
  const showConversion = isConvertedUnit;
  const said = remaining && saidOf(remaining, available, t);

  return (
    <>
      {!level && commonFractions != null && commonFractions.length > 0 ? (
        <FractionQuickSelect
          fractions={commonFractions}
          onSelect={value => onAmountSelect(value, 'preset')}
          selectedValue={selectedFractionValue}
          unit={consumeUnit}
        />
      ) : null}
      {said || showConversion ? (
        <View style={commonStyles.bottomSheetInfoRow}>
          {said ? (
            <Text
              role={remaining.quantity < 0 ? 'error' : 'caption'}
              tone={remaining.quantity < 0 ? 'error' : 'secondary'}
            >
              {said}
            </Text>
          ) : null}
          {showConversion ? (
            <ConversionPreview
              previewText={previewText}
              loading={previewLoading}
              confidence={conversionConfidence}
            />
          ) : null}
        </View>
      ) : null}
      {level ? (
        <PackageLevelSlider
          level={level.level}
          max={level.max}
          onChange={next => onAmountSelect(level.amountAt(next), 'level')}
          says={said ?? level.words}
          others={level.others}
        />
      ) : null}
      {onEnterSize ? (
        <View style={styles.linkRow}>
          <TextLink
            label={t('labels.enterWhatItHolds')}
            onPress={onEnterSize}
            testID={pantryTestIDs.enterSize}
          />
        </View>
      ) : null}
    </>
  );
};

/** What is left after the amount, or that there is not that much. */
const saidOf = (
  remaining: ShownQuantity,
  available: ShownQuantity | null,
  t: Translate<'pantry'>,
): string =>
  remaining.quantity >= 0 || available === null
    ? t('deduction.remainingAfter', {
        amount: formatQuantityForDisplay(remaining.quantity),
        unit: unitLabel(remaining.unit, { quantity: remaining.quantity }),
      })
    : t('deduction.exceedsAvailable', shownParts(available));

const styles = StyleSheet.create({
  // A row, so the link keeps its own width rather than the column's.
  linkRow: {
    flexDirection: 'row',
  },
});
