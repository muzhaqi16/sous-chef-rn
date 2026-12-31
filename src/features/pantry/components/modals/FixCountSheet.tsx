import React from 'react';
import { View } from 'react-native';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { FormInput } from '#components/atoms/FormInput';
import { Text } from '#components/atoms/Text';
import { TextLink } from '#components/atoms/TextLink';
import { Sheet } from '#components/templates/Sheet';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { usePreferredCurrency } from '#hooks/settings/useMoney';
import { useOpening } from '#hooks/ui/useOpening';
import { Telemetry } from '#services/telemetry';
import { commonStyles } from '#styles/commonStyles';
import { reportValidationErrors } from '#utils/validation/common';
import { usePantryPermissions } from '#features/pantry/hooks/usePantryPermissions';
import { useRecordCount } from '#features/pantry/hooks/useRecordCount';
import { useStackCount } from '#features/pantry/hooks/useStackCount';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { useCountBeingFixed, useSetCountBeingFixed } from '#store/useAppStore';
import { StockCountFields } from '../StockCountFields';
import {
  countEvent,
  fixCountDefaults,
  fixCountSchema,
  onlyAsked,
  recordedBy,
  type FixCountValues,
  type CountContext,
  type StockCountValues,
} from '#features/pantry/utils/stockCountFormConfig';

/**
 * Fix the count: what a stack holds now, from what it is recorded to. The app
 * mounts one, and `openFixCount` opens it over whatever is on screen.
 */
export const FixCountSheet: React.FC = () => {
  const pantryItemId = useCountBeingFixed();
  const setCountBeingFixed = useSetCountBeingFixed();
  const isOpen = pantryItemId !== null;
  // Kept through the close, so the form stays as the sheet slides shut.
  const opening = useOpening(isOpen, pantryItemId);
  const close = () => setCountBeingFixed(null);
  return (
    <Sheet
      mode="form"
      visible={isOpen}
      onDismiss={close}
      headerFromContent
      modalOptions={{ stackBehavior: 'push' }}
      contentContainerStyle={commonStyles.bottomSheetContent}
    >
      {opening?.payload ? (
        <FixCountForm
          key={opening.id}
          pantryItemId={opening.payload}
          onClose={close}
        />
      ) : null}
    </Sheet>
  );
};

interface FixCountFormProps {
  pantryItemId: string;
  onClose: () => void;
}

/** One opening's count. */
const FixCountForm: React.FC<FixCountFormProps> = ({
  pantryItemId,
  onClose,
}) => {
  const { t } = useTranslation('pantry');
  const stack = useStackCount(pantryItemId);
  const recordCount = useRecordCount();
  const currency = usePreferredCurrency();
  const { canEditItems } = usePantryPermissions(stack?.pantryId);
  const {
    control,
    getValues,
    handleSubmit,
    setValue,
    formState: { errors, isDirty, isSubmitted },
  } = useForm<FixCountValues, CountContext>({
    resolver: yupResolver(fixCountSchema),
    defaultValues: fixCountDefaults,
    context: { wholeOneOf: () => stack?.opening.wholeOne },
  });
  useSheetUnsavedInput(isDirty);
  const [count, note] = useWatch({ control, name: ['count', 'note'] });

  const change = (changed: Partial<StockCountValues>) =>
    setValue(
      'count',
      { ...getValues('count'), ...changed },
      { shouldDirty: true, shouldValidate: isSubmitted },
    );

  const submit = handleSubmit(values => {
    if (!stack) return;
    onClose();
    const recorded = recordedBy(stack.opening, values.count, currency);
    Telemetry.trackEvent('stock_counted', {
      where: 'item',
      ...countEvent(stack.opening, values.count),
    });
    if (recorded) {
      void recordCount(pantryItemId, recorded, values.note ?? undefined);
    }
  }, reportValidationErrors);
  const save = () => {
    if (stack) setValue('count', onlyAsked(stack.opening, getValues('count')));
    return submit();
  };

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('stockCount.title')}
          onClose={onClose}
          confirm={{
            onPress: () => {
              void save();
            },
            disabled: !canEditItems,
            testID: pantryTestIDs.countSave,
          }}
        />
      </SheetHeaderSlot>
      {stack ? (
        <>
          <Text role="heading">{stack.name}</Text>
          {canEditItems ? null : (
            <Text role="caption" tone="secondary">
              {t('pantrySettings.readOnlyNote')}
            </Text>
          )}
          <StockCountFields
            opening={stack.opening}
            values={count}
            onChange={change}
            errors={errors.count}
          />
          {note === null ? (
            <View style={styles.linkRow}>
              <TextLink
                label={t('stockCount.addNote')}
                onPress={() => setValue('note', '')}
                testID={pantryTestIDs.countNote}
              />
            </View>
          ) : (
            <Controller
              control={control}
              name="note"
              render={({ field }) => (
                <FormInput
                  ref={field.ref}
                  label={t('stockCount.note')}
                  value={field.value ?? ''}
                  onChangeText={field.onChange}
                  autoFocus
                  testID={pantryTestIDs.countNote}
                />
              )}
            />
          )}
        </>
      ) : null}
    </>
  );
};

const styles = StyleSheet.create({
  // A row, so the link keeps its own width rather than the column's.
  linkRow: {
    flexDirection: 'row',
  },
});
