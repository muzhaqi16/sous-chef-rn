import React from 'react';
import { View } from 'react-native';
import { Controller, useController, type Control } from 'react-hook-form';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { FormInput } from '#components/atoms/FormInput';
import { FormCheckbox } from '#components/molecules/FormCheckbox';
import { CollapsibleChipPicker } from '#features/pantry/components/CollapsibleChipPicker';
import { DeductionAmount } from '#features/pantry/components/DeductionAmount';
import { pantryTestIDs } from '#features/pantry/testIDs';
import type { WasteReason } from '#entities/pantryItem/domain/usage';
import { PantryOperation } from '#features/pantry/hooks/useOperationUnits';
import { useWasteForm } from '#features/pantry/hooks/useWasteForm';
import {
  PantryActionHeader,
  PantryActionModal,
} from '#features/pantry/components/modals/PantryActionModal';
import { Text } from '#components/atoms/Text';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import type {
  AmountGivenBy,
  PantryActionSharedState,
  StatedWaste,
  UsedBatch,
} from '#features/pantry/types';
import { WASTE_REASON_OPTIONS } from '#features/pantry/utils/wasteReasons';
import {
  untypedAmount,
  type WasteFormValues,
} from '#features/pantry/utils/wasteFormConfig';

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
  return (
    <PantryActionModal
      visible={visible}
      pantryItemId={pantryItemId}
      onClose={onClose}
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
  const { control, isDirty, stock, save } = useWasteForm({
    shared,
    fromBatch,
    onConfirm,
  });
  useSheetUnsavedInput(isDirty);

  const wasteReasonOptions = WASTE_REASON_OPTIONS.map(
    ({ labelKey, value }) => ({
      label: t(labelKey),
      value,
    }),
  );

  return (
    <>
      <PantryActionHeader
        title={t('jobs.throwOut')}
        confirmLabel={t('labels.save')}
        onClose={onClose}
        onConfirm={ready ? save : null}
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

  return (
    <>
      <DeductionAmount
        ref={amountRef}
        shared={shared}
        value={amount.value ?? untypedAmount(shared)}
        onGive={give}
        error={amountState.error?.message}
        testID={pantryTestIDs.wasteAmount}
      />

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
            placeholder={t('pantryAction.notesPlaceholder')}
            multiline
            numberOfLines={3}
          />
        )}
      />
    </>
  );
};

const styles = StyleSheet.create(theme => ({
  sustainability: {
    gap: theme.spacing.sm,
  },
}));
