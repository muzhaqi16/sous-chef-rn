import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import type { FocusableInputRef } from '#components/atoms/inputRef';
import { TextLink } from '#components/atoms/TextLink';
import { AmountInput } from '#components/molecules/AmountInput';
import { EMPTY_LEVEL } from '#domain/partLevels';
import { ConversionPreview } from '#features/pantry/components/ConversionPreview';
import { useQuantityFeedback } from '#features/pantry/hooks/useQuantityFeedback';
import { pantryTestIDs } from '#features/pantry/testIDs';
import type {
  AmountGivenBy,
  PantryActionSharedState,
} from '#features/pantry/types';
import { actionLevelOf } from '#features/pantry/utils/deductionLevel';
import { shownParts } from '#features/pantry/utils/judgeDeduction';
import { useTranslation } from '#i18n';
import {
  formatQuantityForDisplay,
  formatQuantityForInput,
  labelInUnit,
  unitLabel,
} from '#utils/formatQuantity';
import { parseFractionalInput } from '#utils/fractionUtils';

interface DeductionAmountProps {
  shared: PantryActionSharedState;
  value: string;
  /** Called with the amount given, and how. */
  onGive: (amount: string, by: AmountGivenBy) => void;
  error: string | undefined;
  accessory?: React.ReactNode;
  testID?: string;
  ref?: React.Ref<FocusableInputRef>;
}

/** How much a use or a waste takes, and what it leaves. */
export const DeductionAmount: React.FC<DeductionAmountProps> = ({
  shared,
  value,
  onGive,
  error,
  accessory,
  testID,
  ref,
}) => {
  const { t } = useTranslation('pantry');
  const amount = parseFractionalInput(value);
  const { conversion, remaining, available } = useQuantityFeedback(
    amount,
    shared,
  );
  const level = actionLevelOf(amount, shared);
  const isShort = !!remaining && !!available && remaining.quantity < 0;
  const exceeds = isShort
    ? t('deduction.exceedsAvailable', shownParts(available))
    : undefined;

  return (
    <View style={styles.block}>
      <AmountInput
        ref={ref}
        label={labelInUnit(t('pantryAction.howMuch'), shared.activeUnit)}
        required
        value={value}
        onChangeText={text => onGive(text, 'typed')}
        unit={shared.activeUnitInfo}
        wholeOne={shared.wholeOne}
        error={error ?? exceeds}
        accessory={accessory}
        testID={testID}
        says={
          remaining && !isShort && !error
            ? t('amountInput.remainingAfter', {
                amount: formatQuantityForDisplay(remaining.quantity),
                unit: unitLabel(remaining.unit, {
                  quantity: remaining.quantity,
                }),
              })
            : null
        }
        slider={
          shared.wholeOne === 1
            ? null
            : {
                label: level?.isOneOfSeveral
                  ? t('partSlider.leftInOpen')
                  : t('partSlider.left'),
                isLabelShown: level?.isOneOfSeveral,
                level: level?.level ?? EMPTY_LEVEL,
                max: level?.max,
                of: level?.of ?? (shared.isPackaged ? 'package' : 'one'),
                disabled: !level,
                onChange: next => {
                  if (level)
                    onGive(
                      formatQuantityForInput(level.amountAt(next)),
                      'level',
                    );
                },
                testID: pantryTestIDs.packageLevel,
              }
        }
      >
        {shared.isConvertedUnit ? (
          <ConversionPreview
            previewText={conversion.previewText}
            loading={conversion.previewLoading}
          />
        ) : null}
      </AmountInput>
      {shared.onEnterSize ? (
        <View style={styles.linkRow}>
          <TextLink
            label={t('labels.enterWhatItHolds')}
            onPress={shared.onEnterSize}
            testID={pantryTestIDs.enterSize}
          />
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  block: {
    gap: theme.spacing.sm,
  },
  // A row, so the link keeps its own width rather than the column's.
  linkRow: {
    flexDirection: 'row',
  },
}));
