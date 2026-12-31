import React, { useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Controller, useController, type Control } from 'react-hook-form';
import { AppPressable } from '#components/atoms/AppPressable';
import { Button } from '#components/molecules/Button';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { useTranslation } from '#i18n';
import { FormInput } from '#components/atoms/FormInput';
import { CollapsibleChipPicker } from '#features/pantry/components/CollapsibleChipPicker';
import { DeductionAmount } from '#features/pantry/components/DeductionAmount';
import { allHeld } from '#features/pantry/utils/judgeDeduction';
import type { UsagePurpose } from '#entities/pantryItem/domain/usage';
import { commonStyles } from '#styles/commonStyles';
import { useConsumeForm } from '#features/pantry/hooks/useConsumeForm';
import { PantryOperation } from '#features/pantry/hooks/useOperationUnits';
import {
  PantryActionHeader,
  PantryActionModal,
} from '#features/pantry/components/modals/PantryActionModal';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import { Text } from '#components/atoms/Text';
import { formatQuantityForInput } from '#utils/formatQuantity';
import type {
  AmountGivenBy,
  PantryActionSharedState,
  StatedUse,
  UsedBatch,
} from '#features/pantry/types';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { USE_PURPOSE_OPTIONS } from '#features/pantry/utils/usagePurposes';
import {
  untypedQuantity,
  type ConsumeFormValues,
} from '#features/pantry/utils/consumeFormConfig';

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

export const ConsumePantryItemModal: React.FC<ConsumePantryItemModalProps> = ({
  visible,
  compact = false,
  pantryItemId,
  batch = null,
  onClose,
  onConfirm,
}) => {
  return (
    <PantryActionModal
      visible={visible}
      pantryItemId={pantryItemId}
      onClose={onClose}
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
  /** Taken from one batch, so no order to explain. */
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
  const { control, isDirty, stock, save } = useConsumeForm({
    shared,
    fromBatch,
    onConfirm,
  });
  useSheetUnsavedInput(isDirty);

  const purposeOptions = USE_PURPOSE_OPTIONS.map(({ labelKey, value }) => ({
    label: t(labelKey),
    value,
  }));

  return (
    <>
      <PantryActionHeader
        title={t('jobs.use')}
        confirmLabel={t('labels.save')}
        onClose={onClose}
        onConfirm={pantryItem ? save : null}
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

  return (
    <>
      {/* Quantity Input */}
      <View style={styles.quantity}>
        <DeductionAmount
          ref={quantityRef}
          shared={shared}
          value={quantityInput}
          onGive={give}
          error={quantityState.error?.message}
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
                placeholder={t('pantryAction.notesPlaceholder')}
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

// The amount and what is said of it read as one block.
const styles = StyleSheet.create(theme => ({
  quantity: {
    gap: theme.spacing.sm,
  },
}));
