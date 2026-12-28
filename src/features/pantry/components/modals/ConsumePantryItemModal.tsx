import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import {
  Controller,
  useController,
  useForm,
  type Control,
} from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { AppPressable } from '#components/atoms/AppPressable';
import { Button } from '#components/molecules/Button';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { useTranslation, type TranslationKey } from '#i18n';
import { FractionInput } from '#components/molecules/FractionInput';
import { FormInput } from '#components/atoms/FormInput';
import { CollapsibleChipPicker } from '#features/pantry/components/CollapsibleChipPicker';
import { QuantityInputFeedback } from '#features/pantry/components/QuantityInputFeedback';
import { parseFractionalInput } from '#utils/fractionUtils';
import {
  allHeld,
  deductionCap,
  estimatedDrawOf,
  judgeDeduction,
} from '#features/pantry/utils/judgeDeduction';
import { deductionLevelOf } from '#features/pantry/utils/deductionLevel';
import { useQuantityFeedback } from '#features/pantry/hooks/useQuantityFeedback';
import type { UsagePurpose } from '#entities/pantryItem/domain/usage';
import { commonStyles } from '#styles/commonStyles';
import { PantryOperation } from '#features/pantry/hooks/useOperationUnits';
import {
  PantryActionHeader,
  PantryActionModal,
} from '#features/pantry/components/modals/PantryActionModal';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import { Text } from '#components/atoms/Text';
import { formatQuantityForInput, unitLabel } from '#utils/formatQuantity';
import { reportValidationErrors } from '#utils/validation/common';
import { Telemetry } from '#services/telemetry';
import type {
  AmountGivenBy,
  PantryActionSharedState,
  StatedUse,
  UsedBatch,
} from '#features/pantry/types';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import {
  consumeDefaults,
  consumeSchema,
  untypedQuantity,
  type ConsumeFormValues,
} from './consumeFormConfig';

interface ConsumePantryItemModalProps {
  /** Use all beside the amount, the purpose and notes behind optional details. */
  compact?: boolean;
  visible: boolean;
  pantryItemId: string | null;
  /** A use from this batch alone; absent, the stack's oldest batches go first. */
  batch?: UsedBatch | null;
  onClose: () => void;
  onConfirm: (use: StatedUse) => Promise<unknown>;
}

const PURPOSE_OPTIONS: Array<{
  labelKey: TranslationKey<'pantry'>;
  value: UsagePurpose;
}> = [
  { labelKey: 'consumeItem.purposeCooking', value: 'COOKING' },
  { labelKey: 'labels.mealPrep', value: 'MEAL_PREP' },
  { labelKey: 'usagePurpose.SNACK', value: 'SNACK' },
  { labelKey: 'labels.general', value: 'GENERAL' },
  { labelKey: 'usagePurpose.GIFT', value: 'GIFT' },
  { labelKey: 'consumeItem.purposeTransfer', value: 'TRANSFER' },
];

export const ConsumePantryItemModal: React.FC<ConsumePantryItemModalProps> = ({
  visible,
  compact = false,
  pantryItemId,
  batch = null,
  onClose,
  onConfirm,
}) => {
  const { t } = useTranslation('pantry');
  return (
    <PantryActionModal
      visible={visible}
      pantryItemId={pantryItemId}
      onClose={onClose}
      unitToggleLabel={t('consumeItem.consumeBy')}
      operation={PantryOperation.Consume}
      batch={batch}
      renderForm={(shared, pantryItem) => (
        <ConsumeForm
          compact={compact}
          shared={shared}
          fromBatch={!!batch}
          pantryItem={pantryItem}
          onClose={onClose}
          onConfirm={onConfirm}
        />
      )}
    />
  );
};

interface ConsumeFormProps {
  compact: boolean;
  shared: PantryActionSharedState;
  /** Taken from one batch, so no oldest-first order to explain. */
  fromBatch: boolean;
  pantryItem: Pick<PantryItem, 'activeBatchCount'> | null;
  onClose: () => void;
  onConfirm: ConsumePantryItemModalProps['onConfirm'];
}

const ConsumeForm: React.FC<ConsumeFormProps> = ({
  compact,
  shared,
  fromBatch,
  pantryItem,
  onClose,
  onConfirm,
}) => {
  const { t } = useTranslation('pantry');
  // Once sent, the stock as it was: the use is already off the live one, which
  // would count it twice while the sheet closes.
  const [sentFrom, setSentFrom] = useState<PantryActionSharedState | null>(
    null,
  );
  const stock = sentFrom ?? shared;
  const {
    control,
    handleSubmit,
    trigger,
    formState: { isDirty, isSubmitted },
  } = useForm<ConsumeFormValues>({
    resolver: yupResolver(consumeSchema),
    defaultValues: consumeDefaults,
    context: { shared: stock },
  });
  useSheetUnsavedInput(isDirty);
  // A refusal shown stays true to the stock: a conversion landing or the stock
  // moving checks the amount again.
  const cap = deductionCap(stock);
  useEffect(() => {
    if (isSubmitted) void trigger('quantityInput');
  }, [cap, isSubmitted, trigger]);

  // The caller closes the sheet as the use is sent; a refusal puts the stock
  // back and says why.
  const submit = handleSubmit(
    async ({ quantityInput, givenBy, purpose, notes }) => {
      const judged = judgeDeduction(
        quantityInput ?? untypedQuantity(shared),
        shared,
        'consume',
      );
      if (!judged.ok) return;
      setSentFrom(shared);
      const level = deductionLevelOf(judged.amount, shared);
      const quantity = level?.amount ?? judged.amount;
      if (level) {
        Telemetry.trackEvent('package_amount_stated', {
          where: 'use',
          by: givenBy,
        });
      }
      await onConfirm({
        quantity,
        all: fromBatch && quantity === allHeld(shared),
        purpose,
        notes,
        usageUnitId: shared.activeUnitId,
        estimate: estimatedDrawOf(quantity, shared),
      });
    },
    reportValidationErrors,
  );

  const purposeOptions = PURPOSE_OPTIONS.map(({ labelKey, value }) => ({
    label: t(labelKey),
    value,
  }));

  return (
    <>
      <PantryActionHeader
        title={t('consumeItem.title')}
        confirmLabel={t('labels.confirm')}
        onClose={onClose}
        onConfirm={pantryItem ? () => submit() : null}
      />
      {pantryItem ? (
        <ConsumeFields
          control={control}
          compact={compact}
          shared={stock}
          showFifoHint={!fromBatch && pantryItem.activeBatchCount > 1}
          purposeOptions={purposeOptions}
        />
      ) : null}
    </>
  );
};

const ConsumeFields: React.FC<{
  control: Control<ConsumeFormValues>;
  compact: boolean;
  shared: PantryActionSharedState;
  showFifoHint: boolean;
  purposeOptions: Array<{ label: string; value: UsagePurpose }>;
}> = ({ control, compact, shared, showFifoHint, purposeOptions }) => {
  const { t } = useTranslation('pantry');
  const [details, setDetails] = useState(false);
  const {
    field: { ref: quantityRef, ...quantity },
    fieldState: quantityState,
  } = useController({
    control,
    name: 'quantityInput',
  });
  const { field: givenBy } = useController({ control, name: 'givenBy' });
  const give = (amount: string, by: AmountGivenBy) => {
    quantity.onChange(amount);
    givenBy.onChange(by);
  };
  const quantityInput = quantity.value ?? untypedQuantity(shared);
  const useAll = allHeld(shared);
  const activeUnitText = unitLabel(shared.activeUnit);
  const consumeAmount = parseFractionalInput(quantityInput);
  const { conversion, remaining, available } = useQuantityFeedback(
    consumeAmount,
    shared,
  );

  return (
    <>
      {/* Quantity Input */}
      <View style={styles.quantity}>
        <FractionInput
          label={
            // A row made offline holds a unit with no symbol to name.
            activeUnitText
              ? `${t('consumeItem.quantityToConsume')} (${activeUnitText})`
              : t('consumeItem.quantityToConsume')
          }
          error={quantityState.error?.message}
          required
          ref={quantityRef}
          value={quantityInput}
          onChangeText={text => give(text, 'typed')}
          testID={pantryTestIDs.consumeQuantity}
          accessory={
            compact ? (
              <Button
                variant="outline"
                size="small"
                testID={pantryTestIDs.consumeUseAll}
                title={t('consumeItem.useAll')}
                disabled={useAll == null || useAll <= 0}
                onPress={() => {
                  if (useAll != null) {
                    give(formatQuantityForInput(useAll), 'preset');
                  }
                }}
              />
            ) : null
          }
        />
        <QuantityInputFeedback
          // A message on the field says it; the line below would repeat it.
          remaining={quantityState.error ? null : remaining}
          available={available}
          consumeUnit={shared.activeUnit}
          isConvertedUnit={shared.isConvertedUnit}
          previewText={conversion.previewText}
          previewLoading={conversion.previewLoading}
          conversionConfidence={conversion.confidence}
          level={deductionLevelOf(consumeAmount, shared)}
          commonFractions={shared.commonFractions}
          onAmountSelect={(value, by) =>
            give(formatQuantityForInput(value), by)
          }
          selectedFractionValue={consumeAmount ?? undefined}
          onEnterSize={shared.onEnterSize}
        />
        {showFifoHint ? (
          <Text role="caption" style={commonStyles.bottomSheetHelperText}>
            {t('consumeItem.fifoHint')}
          </Text>
        ) : null}
      </View>

      {!!compact && (
        <AppPressable
          testID={pantryTestIDs.consumeDetails}
          accessibilityRole="button"
          accessibilityLabel={t('consumeItem.optionalDetails')}
          accessibilityState={{ expanded: details }}
          onPress={() => setDetails(shown => !shown)}
        >
          <Text role="body">{t('consumeItem.optionalDetails')}</Text>
        </AppPressable>
      )}
      {!!(!compact || details) && (
        <>
          {/* Purpose Selection */}
          <Controller
            control={control}
            name="purpose"
            render={({ field }) => (
              <CollapsibleChipPicker
                label={t('consumeItem.purpose')}
                options={purposeOptions}
                selectedValue={field.value}
                onSelect={field.onChange}
              />
            )}
          />

          {/* Notes */}
          <Controller
            control={control}
            name="notes"
            render={({ field }) => (
              <FormInput
                ref={field.ref}
                label={t('labels.notes')}
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                placeholder={t('consumeItem.notesPlaceholder')}
                multiline
                numberOfLines={3}
              />
            )}
          />
        </>
      )}
    </>
  );
};

// The field and the feedback on what it holds read as one block.
const styles = StyleSheet.create(theme => ({
  quantity: {
    gap: theme.spacing.sm,
  },
}));
