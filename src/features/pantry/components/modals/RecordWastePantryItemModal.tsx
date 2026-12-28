import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import {
  Controller,
  useController,
  useForm,
  type Control,
} from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { FractionInput } from '#components/molecules/FractionInput';
import { FormInput } from '#components/atoms/FormInput';
import { FormCheckbox } from '#components/molecules/FormCheckbox';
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
import type { WasteReason } from '#entities/pantryItem/domain/usage';
import { PantryOperation } from '#features/pantry/hooks/useOperationUnits';
import {
  PantryActionHeader,
  PantryActionModal,
} from '#features/pantry/components/modals/PantryActionModal';
import { Text } from '#components/atoms/Text';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { formatQuantityForInput } from '#utils/formatQuantity';
import { reportValidationErrors } from '#utils/validation/common';
import { Telemetry } from '#services/telemetry';
import type {
  AmountGivenBy,
  PantryActionSharedState,
  StatedWaste,
  UsedBatch,
} from '#features/pantry/types';
import { WASTE_REASON_OPTIONS } from '#features/pantry/utils/wasteReasons';
import {
  untypedAmount,
  wasteDefaults,
  wasteSchema,
  type WasteFormValues,
} from './wasteFormConfig';

interface RecordWastePantryItemModalProps {
  visible: boolean;
  pantryItemId: string | null;
  /** A waste from this batch alone; absent, the stack's oldest batches go first. */
  batch?: UsedBatch | null;
  onClose: () => void;
  /** The caller closes the sheet as the waste is sent; resolves on the answer. */
  onConfirm: (waste: StatedWaste) => Promise<unknown>;
}

export const RecordWastePantryItemModal: React.FC<
  RecordWastePantryItemModalProps
> = ({ visible, pantryItemId, batch = null, onClose, onConfirm }) => {
  const { t } = useTranslation('pantry');
  return (
    <PantryActionModal
      visible={visible}
      pantryItemId={pantryItemId}
      onClose={onClose}
      unitToggleLabel={t('recordWaste.wasteBy')}
      operation={PantryOperation.Waste}
      batch={batch}
      renderForm={(shared, pantryItem) => (
        <WasteForm
          shared={shared}
          fromBatch={!!batch}
          ready={!!pantryItem}
          onClose={onClose}
          onConfirm={onConfirm}
        />
      )}
    />
  );
};

interface WasteFormProps {
  shared: PantryActionSharedState;
  /** Taken from one batch, where all it holds is the batch thrown out. */
  fromBatch: boolean;
  /** The stack is read, so there is something to record. */
  ready: boolean;
  onClose: () => void;
  onConfirm: RecordWastePantryItemModalProps['onConfirm'];
}

const WasteForm: React.FC<WasteFormProps> = ({
  shared,
  fromBatch,
  ready,
  onClose,
  onConfirm,
}) => {
  const { t } = useTranslation('pantry');
  // Once sent, the stock as it was: the waste is already off the live one, which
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
  } = useForm<WasteFormValues>({
    resolver: yupResolver(wasteSchema),
    defaultValues: wasteDefaults,
    context: { shared: stock },
  });
  useSheetUnsavedInput(isDirty);
  // A refusal shown stays true to the stock: a conversion landing or the stock
  // moving checks the amount again.
  const cap = deductionCap(stock);
  useEffect(() => {
    if (isSubmitted) void trigger('amountInput');
  }, [cap, isSubmitted, trigger]);

  // A refusal puts the stock back and says why, the sheet already closed.
  const submit = handleSubmit(
    async ({
      amountInput,
      givenBy,
      wasteReason,
      isComposted,
      isRecycled,
      notes,
    }) => {
      const judged = judgeDeduction(
        amountInput ?? untypedAmount(shared),
        shared,
        'waste',
      );
      if (!judged.ok) return;
      setSentFrom(shared);
      const level = deductionLevelOf(judged.amount, shared);
      const quantity = level?.amount ?? judged.amount;
      if (level) {
        Telemetry.trackEvent('package_amount_stated', {
          where: 'waste',
          by: givenBy,
        });
      }
      await onConfirm({
        quantity,
        all: fromBatch && quantity === allHeld(shared),
        wasteReason,
        isComposted,
        isRecycled,
        notes,
        usageUnitId: shared.activeUnitId,
        estimate: estimatedDrawOf(quantity, shared),
      });
    },
    reportValidationErrors,
  );

  const wasteReasonOptions = WASTE_REASON_OPTIONS.map(
    ({ labelKey, value }) => ({
      label: t(labelKey),
      value,
    }),
  );

  return (
    <>
      <PantryActionHeader
        title={t('labels.recordWaste')}
        confirmLabel={t('labels.recordWaste')}
        onClose={onClose}
        onConfirm={ready ? () => submit() : null}
      />
      {ready ? (
        <WasteFields
          control={control}
          shared={stock}
          wasteReasonOptions={wasteReasonOptions}
        />
      ) : null}
    </>
  );
};

const WasteFields: React.FC<{
  control: Control<WasteFormValues>;
  shared: PantryActionSharedState;
  wasteReasonOptions: Array<{ label: string; value: WasteReason }>;
}> = ({ control, shared, wasteReasonOptions }) => {
  const { t } = useTranslation('pantry');
  const {
    field: { ref: amountRef, ...amount },
    fieldState: amountState,
  } = useController({
    control,
    name: 'amountInput',
  });
  const { field: givenBy } = useController({ control, name: 'givenBy' });
  const give = (next: string, by: AmountGivenBy) => {
    amount.onChange(next);
    givenBy.onChange(by);
  };
  const wasteAmountInput = amount.value ?? untypedAmount(shared);
  const wasteAmount = parseFractionalInput(wasteAmountInput);
  const { conversion, remaining, available } = useQuantityFeedback(
    wasteAmount,
    shared,
  );

  return (
    <>
      {/* Waste Amount Input */}
      <View style={styles.quantity}>
        <FractionInput
          label={t('recordWaste.wasteAmount')}
          required
          ref={amountRef}
          value={wasteAmountInput}
          onChangeText={text => give(text, 'typed')}
          error={amountState.error?.message}
        />
        <QuantityInputFeedback
          // A message on the field says it; the line below would repeat it.
          remaining={amountState.error ? null : remaining}
          available={available}
          consumeUnit={shared.activeUnit}
          isConvertedUnit={shared.isConvertedUnit}
          previewText={conversion.previewText}
          previewLoading={conversion.previewLoading}
          conversionConfidence={conversion.confidence}
          level={deductionLevelOf(wasteAmount, shared)}
          commonFractions={shared.commonFractions}
          onAmountSelect={(value, by) =>
            give(formatQuantityForInput(value), by)
          }
          selectedFractionValue={wasteAmount ?? undefined}
          onEnterSize={shared.onEnterSize}
        />
      </View>

      {/* Waste Reason Selection */}
      <Controller
        control={control}
        name="wasteReason"
        render={({ field }) => (
          <CollapsibleChipPicker
            label={t('recordWaste.wasteReason')}
            options={wasteReasonOptions}
            selectedValue={field.value}
            onSelect={field.onChange}
          />
        )}
      />

      {/* Sustainability Tracking */}
      <View style={styles.sustainability}>
        <Text role="label">{t('recordWaste.sustainability')}</Text>
        <Controller
          control={control}
          name="isComposted"
          render={({ field }) => (
            <FormCheckbox
              label={t('recordWaste.composted')}
              checked={field.value}
              onPress={() => field.onChange(!field.value)}
            />
          )}
        />
        <Controller
          control={control}
          name="isRecycled"
          render={({ field }) => (
            <FormCheckbox
              label={t('recordWaste.recycledPackaging')}
              checked={field.value}
              onPress={() => field.onChange(!field.value)}
            />
          )}
        />
      </View>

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
            placeholder={t('recordWaste.notesPlaceholder')}
            multiline
            numberOfLines={3}
          />
        )}
      />
    </>
  );
};

const styles = StyleSheet.create(theme => ({
  // The field and the feedback on what it holds read as one block.
  quantity: {
    gap: theme.spacing.sm,
  },
  sustainability: {
    gap: theme.spacing.sm,
  },
}));
