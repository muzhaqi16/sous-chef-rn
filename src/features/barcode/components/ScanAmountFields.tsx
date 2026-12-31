import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { DropdownStack } from '#components/atoms/DropdownStack';
import {
  Controller,
  useController,
  useWatch,
  type UseFormReturn,
} from 'react-hook-form';
import { useTranslation } from '#i18n';
import { DatePickerField } from '#components/molecules/DatePickerField';
import { AmountInput } from '#components/molecules/AmountInput';
import { UnitAutocompleteField } from '#features/catalog/ui/autocomplete/UnitAutocompleteField';
import { useHeldUnitResolver } from '#features/catalog/hooks/useResolveUnit';
import { PackageContentsFields } from '#features/catalog/ui/PackageContentsFields';
import { statesContents, takesContents } from '#domain/stockAmount';
import { barcodeTestIDs } from '#features/barcode/testIDs';
import { fromDateKey, toDateKey } from '#domain/dateKey';
import type {
  ScannedProductFormContext,
  ScannedProductFormValues,
} from '#features/barcode/utils/scannedProductFormConfig';

/**
 * What a scanned product adds, in its sheet: the amount, what each package
 * holds, and the date on its label.
 */
export const ScanAmountFields: React.FC<{
  form: UseFormReturn<ScannedProductFormValues, ScannedProductFormContext>;
}> = ({ form }) => {
  const { t } = useTranslation('barcode');
  const { control, getValues, setValue, trigger } = form;
  const { isSubmitted } = form.formState;
  const { pickedOrHeld, unitNamedBy } = useHeldUnitResolver();
  const [unitDisplay, unitType, sizeInput, packageUnitId] = useWatch({
    control,
    name: ['unitDisplay', 'unitType', 'sizeInput', 'unitId'],
  });
  const holdsContents = takesContents(unitType);
  // Each unit's rule reports on its id, whose input its text field is.
  const {
    field: { ref: unitRef },
    fieldState: unitState,
  } = useController({ control, name: 'unitId' });
  const {
    field: { ref: sizeUnitRef },
    fieldState: sizeUnitState,
  } = useController({ control, name: 'sizeUnitId' });
  const {
    field: { ref: sizeRef, ...sizeField },
    fieldState: sizeState,
  } = useController({
    control,
    name: 'sizeInput',
    // Whole packages and the size's unit are asked for only with a size.
    rules: { deps: ['quantityInput', 'sizeUnitId'] },
  });
  const { field: sizeUnitField } = useController({
    control,
    name: 'sizeUnitDisplay',
  });
  const { field: expiryField } = useController({ control, name: 'expiresOn' });

  return (
    <View style={styles.fields}>
      <DropdownStack>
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
              wholeOne={statesContents({ unitType, sizeInput }) ? 1 : null}
              unitField={
                <Controller
                  control={control}
                  name="unitDisplay"
                  render={({ field }) => (
                    <UnitAutocompleteField
                      variant="inline"
                      chaining={{ inputRef: unitRef }}
                      // The sheet sizes to its content, shorter than the list.
                      reserveDropdownSpace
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
                        // A keystroke drops the pick, leaving the held unit the
                        // text names.
                        const unit = pickedOrHeld(
                          unitId,
                          pickedType,
                          getValues('unitDisplay'),
                        );
                        setValue('unitType', unit.type);
                        setValue('unitId', unit.id, {
                          shouldValidate: isSubmitted,
                        });
                        const shown = unitSymbol ?? unitName;
                        if (shown) setValue('unitDisplay', shown);
                        // A measure holds nothing, which retires a contents message.
                        if (isSubmitted) {
                          void trigger(['quantityInput', 'sizeUnitId']);
                        }
                      }}
                      error={unitState.error?.message}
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
            variant="inline"
            reserveDropdownSpace
            sizeRef={sizeRef}
            unitRef={sizeUnitRef}
            size={sizeField.value}
            onSizeChange={sizeField.onChange}
            sizeError={sizeState.error?.message}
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
                shouldValidate: isSubmitted,
              });
              const shown = unitSymbol ?? unitName;
              if (shown) setValue('sizeUnitDisplay', shown);
            }}
            unitError={sizeUnitState.error?.message}
            sizeTestID={barcodeTestIDs.scanAmountSize}
            unitTestID={barcodeTestIDs.scanAmountSizeUnit}
          />
        ) : null}
        <DatePickerField
          label={t('labels.expirationDate')}
          value={expiryField.value ? fromDateKey(expiryField.value) : null}
          onChange={date => expiryField.onChange(date ? toDateKey(date) : null)}
          placeholder={t('instructions.expiryOptional')}
          minimumDate={new Date()}
          clearable
          testID={barcodeTestIDs.scanExpiry}
        />
      </DropdownStack>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  fields: {
    gap: theme.layout.stackGap,
  },
}));
