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
  judgeDeduction,
} from '#features/pantry/utils/judgeDeduction';
import { useQuantityFeedback } from '#features/pantry/hooks/useQuantityFeedback';
import type { WasteReason } from '#graphql/generated/schemaTypes';
import { PantryOperation } from '#features/pantry/hooks/useOperationUnits';
import {
  PantryActionHeader,
  PantryActionModal,
} from '#features/pantry/components/modals/PantryActionModal';
import { Text } from '#components/atoms/Text';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { localizeNumericHint } from '#utils/formatters/number';
import { formatQuantityForInput } from '#utils/formatQuantity';
import { reportValidationErrors } from '#utils/validation/common';
import type {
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
  const { t } = useTranslation();
  return (
    <PantryActionModal
      visible={visible}
      pantryItemId={pantryItemId}
      onClose={onClose}
      snapPoint="80%"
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
  const { t } = useTranslation();
  const {
    control,
    handleSubmit,
    trigger,
    formState: { isDirty, isSubmitted },
  } = useForm<WasteFormValues>({
    resolver: yupResolver(wasteSchema),
    defaultValues: wasteDefaults,
    context: { shared },
  });
  useSheetUnsavedInput(isDirty);
  // Sent, the waste is already off the stack this form reads, so the amount is
  // held to it no more: it would count the waste twice while the sheet closes.
  const [sent, setSent] = useState(false);
  // A refusal shown stays true to the stock: a conversion landing or the stock
  // moving checks the amount again.
  const cap = deductionCap(shared);
  useEffect(() => {
    if (isSubmitted && !sent) void trigger('amountInput');
  }, [cap, isSubmitted, sent, trigger]);

  // A refusal puts the stock back and says why, the sheet already closed.
  const submit = handleSubmit(
    async ({ amountInput, wasteReason, isComposted, isRecycled, notes }) => {
      const judged = judgeDeduction(
        amountInput ?? untypedAmount(shared),
        shared,
        'waste',
      );
      if (!judged.ok) return;
      setSent(true);
      await onConfirm({
        quantity: judged.amount,
        all: fromBatch && judged.amount === allHeld(shared),
        wasteReason,
        isComposted,
        isRecycled,
        notes,
        usageUnitId: shared.activeUnitId,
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
          sent={sent}
          shared={shared}
          wasteReasonOptions={wasteReasonOptions}
        />
      ) : null}
    </>
  );
};

const WasteFields: React.FC<{
  control: Control<WasteFormValues>;
  /** The waste is sent: the stock read already holds it. */
  sent: boolean;
  shared: PantryActionSharedState;
  wasteReasonOptions: Array<{ label: string; value: WasteReason }>;
}> = ({ control, sent, shared, wasteReasonOptions }) => {
  const { t } = useTranslation();
  const {
    field: { ref: amountRef, ...amount },
    fieldState: amountState,
  } = useController({
    control,
    name: 'amountInput',
  });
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
          onChangeText={amount.onChange}
          placeholder={localizeNumericHint(t('labels.eG1114Or15'))}
          error={amountState.error?.message}
        />
        <QuantityInputFeedback
          // A message on the field says it; the line below would repeat it.
          remaining={amountState.error || sent ? null : remaining}
          available={available}
          consumeUnit={shared.activeUnit}
          isConvertedUnit={shared.isConvertedUnit}
          previewText={conversion.previewText}
          previewLoading={conversion.previewLoading}
          conversionConfidence={conversion.confidence}
          commonFractions={shared.commonFractions}
          onFractionSelect={value =>
            amount.onChange(formatQuantityForInput(value))
          }
          selectedFractionValue={wasteAmount ?? undefined}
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
