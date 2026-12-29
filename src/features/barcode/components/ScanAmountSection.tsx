import React from 'react';
import { View } from 'react-native';
import {
  Controller,
  useController,
  useWatch,
  type UseFormReturn,
} from 'react-hook-form';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { AppPressable } from '#components/atoms/AppPressable';
import { Card } from '#components/atoms/Card';
import { Icon } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import { DatePickerField } from '#components/molecules/DatePickerField';
import { AmountInput } from '#components/molecules/AmountInput';
import { UnitAutocompleteField } from '#features/catalog/ui/autocomplete/UnitAutocompleteField';
import { useHeldUnitResolver } from '#features/catalog/hooks/useResolveUnit';
import { PackageContentsFields } from '#features/catalog/ui/PackageContentsFields';
import { statesContents, takesContents } from '#domain/stockAmount';
import { barcodeTestIDs } from '#features/barcode/testIDs';
import {
  formatQuantityWithUnit,
  type QuantityDisplayOptions,
} from '#utils/formatQuantity';
import { parseFractionalInput } from '#utils/fractionUtils';
import { parseDecimalInput } from '#utils/parseDecimalInput';
import { fromDateKey, toDateKey } from '#domain/dateKey';
import type { ScanAmountFormValues } from './scanAmountFormConfig';

interface ScanAmountSectionProps {
  form: UseFormReturn<ScanAmountFormValues>;
  /** The fields show once opened; until then the summary stands for them. */
  editing: boolean;
  onEdit: () => void;
  /**
   * The held stack the add joins while it is in that stack's unit, read as its
   * row reads it. In another unit the server may open a stack of its own.
   */
  joins?: { amount: string | null; unitId: string } | null;
  /** The add, at the card's foot: it adds what the card says, fields open or not. */
  action?: React.ReactNode;
}

const AS_DECIMAL: QuantityDisplayOptions = { notation: 'decimal' };

/**
 * What a pantry add from a scan records: the amount, read as text and opened
 * to edit, and the label's expiry date, a field in either state.
 */
export const ScanAmountSection: React.FC<ScanAmountSectionProps> = ({
  form,
  editing,
  onEdit,
  joins,
  action,
}) => {
  const { t } = useTranslation('barcode');
  const { control, getValues, setValue, trigger } = form;
  const { pickedOrHeld, unitNamedBy } = useHeldUnitResolver();
  const [
    quantityInput,
    unitDisplay,
    unitType,
    sizeInput,
    sizeUnitDisplay,
    packageUnitId,
  ] = useWatch({
    control,
    name: [
      'quantityInput',
      'unitDisplay',
      'unitType',
      'sizeInput',
      'sizeUnitDisplay',
      'unitId',
    ],
  });
  const holdsContents = takesContents(unitType);
  const { fieldState: unitState } = useController({ control, name: 'unitId' });
  const { fieldState: sizeUnitState } = useController({
    control,
    name: 'sizeUnitId',
  });
  const {
    field: { ref: sizeRef, ...sizeField },
    fieldState: sizeState,
  } = useController({
    control,
    name: 'sizeInput',
  });
  const { field: sizeUnitField } = useController({
    control,
    name: 'sizeUnitDisplay',
  });
  const { field: expiryField } = useController({ control, name: 'expiresOn' });

  // Read here, closed or open: a field state subscribes when it is read, and a
  // refusal arrives as the card opens.
  const unitError = unitState.error?.message;
  const sizeError = sizeState.error?.message;
  const sizeUnitError = sizeUnitState.error?.message;

  const amount = formatQuantityWithUnit(parseFractionalInput(quantityInput), {
    symbol: unitDisplay,
  });
  const size =
    holdsContents && sizeInput.trim()
      ? formatQuantityWithUnit(
          parseDecimalInput(sizeInput),
          { symbol: sizeUnitDisplay },
          AS_DECIMAL,
        )
      : null;
  const stated = size ? t('barcode.amount.ofSize', { amount, size }) : amount;
  // A held product joins its stack: the summary says so ("Adds 1 can to your 2 cans").
  const summary =
    joins?.amount && joins.unitId === packageUnitId
      ? t('barcode.amount.joinsHeld', { amount: stated, held: joins.amount })
      : stated;

  const expiry = (
    <DatePickerField
      label={t('labels.expirationDate')}
      value={expiryField.value ? fromDateKey(expiryField.value) : null}
      onChange={date => expiryField.onChange(date ? toDateKey(date) : null)}
      placeholder={t('instructions.expiryOptional')}
      minimumDate={new Date()}
      clearable
      testID={barcodeTestIDs.scanExpiry}
    />
  );

  if (!editing) {
    return (
      <Card style={styles.summaryCard}>
        <AppPressable
          onPress={onEdit}
          accessibilityRole="button"
          style={styles.summary}
          testID={barcodeTestIDs.scanAmountSummary}
        >
          <View style={styles.summaryText}>
            <Text role="caption" tone="secondary">
              {t('barcode.amount.title')}
            </Text>
            <Text role="bodyStrong">{summary}</Text>
          </View>
          <Text role="label" tone="accent">
            {t('labels.edit')}
          </Text>
          <Icon name="chevron-forward" size="xs" tone="primary" />
        </AppPressable>
        {expiry}
        {action}
      </Card>
    );
  }

  return (
    <Card style={styles.editor}>
      <Text role="caption" tone="secondary">
        {t('barcode.amount.title')}
      </Text>
      <Controller
        control={control}
        name="quantityInput"
        render={({ field: quantity, fieldState }) => (
          <AmountInput
            ref={quantity.ref}
            label={t('labels.quantity')}
            required
            value={quantity.value}
            onChangeText={quantity.onChange}
            error={fieldState.error?.message}
            testID={barcodeTestIDs.scanAmountQuantity}
            unit={unitNamedBy(packageUnitId, unitDisplay) ?? null}
            wholeOnly={statesContents({ unitType, sizeInput })}
            unitField={
              <Controller
                control={control}
                name="unitDisplay"
                render={({ field }) => (
                  <UnitAutocompleteField
                    variant="modal"
                    label={t('labels.unit')}
                    required
                    value={field.value}
                    onChangeText={field.onChange}
                    onUnitSelected={(
                      unitId,
                      unitName,
                      pickedType,
                      unitSymbol,
                    ) => {
                      // A keystroke drops the pick, leaving the held unit the text
                      // names; only a unit is checked here, so the error waits for a
                      // submit without one.
                      const unit = pickedOrHeld(
                        unitId,
                        pickedType,
                        getValues('unitDisplay'),
                      );
                      setValue('unitType', unit.type);
                      setValue('unitId', unit.id, {
                        shouldValidate: unit.id !== null,
                      });
                      const shown = unitSymbol ?? unitName;
                      if (shown) setValue('unitDisplay', shown);
                      // A measure holds nothing, which retires a contents message.
                      if (form.formState.isSubmitted) {
                        void trigger(['quantityInput', 'sizeUnitId']);
                      }
                    }}
                    error={unitError}
                    placeholder={t('labels.pcsDozen')}
                    testID={barcodeTestIDs.scanAmountUnit}
                  />
                )}
              />
            }
          />
        )}
      />

      {holdsContents ? (
        <PackageContentsFields
          variant="modal"
          sizeRef={sizeRef}
          size={sizeField.value}
          onSizeChange={text => {
            sizeField.onChange(text);
            // Only a size asks for its unit, so clearing it clears that error;
            // re-checked only once shown, never mid-typing.
            if (sizeUnitError) void trigger('sizeUnitId');
          }}
          sizeError={sizeError}
          unit={sizeUnitField.value}
          onUnitChange={sizeUnitField.onChange}
          onUnitSelected={(unitId, unitName, pickedType, unitSymbol) => {
            const unit = pickedOrHeld(
              unitId,
              pickedType,
              getValues('sizeUnitDisplay'),
            );
            setValue('sizeUnitType', unit.type);
            setValue('sizeUnitId', unit.id, {
              shouldDirty: true,
              shouldValidate: unit.id !== null,
            });
            const shown = unitSymbol ?? unitName;
            if (shown) setValue('sizeUnitDisplay', shown);
          }}
          unitError={sizeUnitError}
          sizeTestID={barcodeTestIDs.scanAmountSize}
          unitTestID={barcodeTestIDs.scanAmountSizeUnit}
        />
      ) : null}
      {expiry}
      {action}
    </Card>
  );
};

const styles = StyleSheet.create(theme => ({
  summaryCard: {
    gap: theme.layout.stackGap,
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  summaryText: {
    flex: 1,
    gap: theme.spacing.xs,
  },
  editor: {
    gap: theme.layout.stackGap,
  },
}));
