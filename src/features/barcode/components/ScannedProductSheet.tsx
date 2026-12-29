import React, { useEffect } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { DropdownStack } from '#components/atoms/DropdownStack';
import { FormInput } from '#components/atoms/FormInput';
import { Text } from '#components/atoms/Text';
import { Button } from '#components/molecules/Button';
import { Sheet } from '#components/templates/Sheet';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import type { StorageState } from '#entities/pantryItem/domain/pantryItem';
import {
  useListedProduct,
  type ShownProduct,
} from '#features/barcode/hooks/useListedProduct';
import { useProductDietaryAlerts } from '#features/barcode/hooks/useProductDietaryAlerts';
import { barcodeTestIDs } from '#features/barcode/testIDs';
import { listedAnswerOf } from '#features/barcode/utils/listedProduct';
import { refusedFieldOf } from '#features/barcode/utils/refusedField';
import { packageUnitFields } from '#features/barcode/utils/scanAmount';
import { useResolveUnit } from '#features/catalog/hooks/useResolveUnit';
import { StorageStateControl } from '#features/catalog/ui/StorageStateControl';
import type {
  ListedChoices,
  ListedProduct,
} from '#features/pantry/domain/scanList';
import { HouseholdAlerts } from '#features/profile/ui/HouseholdAlerts';
import { useOpening } from '#hooks/ui/useOpening';
import { useTranslation } from '#i18n';
import { generateEntityId } from '#utils/generateEntityId';
import { reportValidationErrors } from '#utils/validation/common';
import { ScanAmountFields } from './ScanAmountFields';
import {
  scannedProductSchema,
  type ScannedProductFormContext,
  type ScannedProductFormValues,
} from './scannedProductFormConfig';

interface ScannedProductFormProps {
  row: ListedProduct;
  product: ShownProduct;
  /** Where the whole list goes; null puts each where it is usually kept. */
  listState: StorageState | null;
  onSave: (count: number, choices: ListedChoices) => void;
  onAbout: () => void;
  onClose: () => void;
}

// Mounted per opening, so the row's values are the form's seed.
const ScannedProductForm: React.FC<ScannedProductFormProps> = ({
  row,
  product: { item, name, as, values },
  listState,
  onSave,
  onAbout,
  onClose,
}) => {
  const { t } = useTranslation('barcode');
  const asksName = !item;
  // With no name yet, the name is all that is asked.
  const isUnnamed = name === null;
  const keptIn = row.storageState ?? listState;
  const { alerts, check } = useProductDietaryAlerts(item?.id ?? null);
  const form = useForm<ScannedProductFormValues, ScannedProductFormContext>({
    resolver: yupResolver(scannedProductSchema),
    context: { asksName },
    defaultValues: {
      ...values,
      name: row.typed?.name ?? '',
      storageState: keptIn,
    },
  });
  const { control, getValues, setError, setValue, handleSubmit } = form;
  const { isDirty } = form.formState;
  useSheetUnsavedInput(isDirty);

  // The device's units hydrate after mount: a unit field still empty takes
  // the package unit once they do.
  const { packageUnit } = as;
  useEffect(() => {
    if (!packageUnit || getValues('unitId') || getValues('unitDisplay')) return;
    const fields = packageUnitFields(packageUnit);
    setValue('unitDisplay', fields.unitDisplay);
    setValue('unitType', fields.unitType);
    setValue('unitId', fields.unitId, { shouldValidate: true });
  }, [getValues, setValue, packageUnit]);

  // Shown on the field it names as the sheet opens, until that field changes.
  const refusal = row.refusal?.reason;
  const refusedOn = refusedFieldOf(row.refusal?.field);
  useEffect(() => {
    if (refusal && refusedOn) {
      setError(refusedOn, { type: 'server', message: refusal });
    }
  }, [refusal, refusedOn, setError]);

  // A unit typed and not picked goes as the unit it names, asking the API for a
  // spelling the device does not hold; one naming none is refused on its field.
  const { unitToAdopt } = useResolveUnit();
  const adoptTypedUnits = async () => {
    const typed = getValues();
    const [unit, sizeUnit] = await Promise.all([
      unitToAdopt(typed.unitDisplay, typed.unitId),
      unitToAdopt(typed.sizeUnitDisplay, typed.sizeUnitId),
    ]);
    if (unit) {
      setValue('unitId', unit.id);
      setValue('unitType', unit.type);
      setValue('unitDisplay', unit.label);
    }
    if (sizeUnit) {
      setValue('sizeUnitId', sizeUnit.id);
      setValue('sizeUnitType', sizeUnit.type);
      setValue('sizeUnitDisplay', sizeUnit.label);
    }
  };

  const save = async (then: () => void) => {
    await adoptTypedUnits();
    await handleSubmit(stated => {
      const { count, ...choices } = listedAnswerOf(stated, row, as);
      onSave(count, {
        ...choices,
        ...(stated.storageState &&
          stated.storageState !== listState && {
            storageState: stated.storageState,
          }),
        ...(asksName && {
          typed: {
            name: stated.name.trim(),
            itemId: row.typed?.itemId ?? generateEntityId(),
          },
        }),
      });
      then();
    }, reportValidationErrors)();
  };

  const place = useWatch({ control, name: 'storageState' });
  const keepIn = (state: StorageState | null) =>
    setValue('storageState', state, { shouldDirty: true });

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={name ?? t('scanList.nameIt')}
          onClose={onClose}
          confirm={{
            onPress: () => {
              void save(onClose);
            },
            testID: barcodeTestIDs.scannedProductSave,
          }}
        />
      </SheetHeaderSlot>

      {alerts.length > 0 ? (
        <View style={styles.alerts}>
          <HouseholdAlerts
            name={name ?? ''}
            alerts={alerts}
            isStale={check === 'stale'}
            testID={barcodeTestIDs.householdAlerts}
          />
        </View>
      ) : null}

      <DropdownStack>
        {refusal && !refusedOn ? (
          <Text role="error" tone="error">
            {refusal}
          </Text>
        ) : null}
        {asksName ? (
          <Text role="caption" tone="secondary">
            {t('barcode.barcodeValue', {
              barcode: row.barcodes[0]?.value ?? '',
            })}
          </Text>
        ) : null}
        {asksName ? (
          <Controller
            control={control}
            name="name"
            render={({ field, fieldState }) => (
              <FormInput
                ref={field.ref}
                label={t('labels.itemName')}
                required
                value={field.value}
                onChangeText={field.onChange}
                error={fieldState.error?.message}
                autoFocus={isUnnamed}
                testID={barcodeTestIDs.scannedProductName}
              />
            )}
          />
        ) : null}
        {isUnnamed ? null : <ScanAmountFields form={form} />}
        {isUnnamed ? null : listState === null ? (
          <StorageStateControl
            label={t('scanList.keptIn')}
            offersUsual
            value={place}
            onChange={keepIn}
            testID={barcodeTestIDs.scannedProductPlace}
          />
        ) : (
          <StorageStateControl
            label={t('scanList.keptIn')}
            value={place ?? listState}
            onChange={keepIn}
            testID={barcodeTestIDs.scannedProductPlace}
          />
        )}
      </DropdownStack>

      {item ? (
        <Button
          variant="ghost"
          icon="information-circle-outline"
          onPress={() => {
            const open = () => {
              onClose();
              onAbout();
            };
            // What was typed is kept, or refused here, before it is left.
            if (isDirty) void save(open);
            else open();
          }}
          testID={barcodeTestIDs.scannedProductAbout}
        >
          {t('scanList.about')}
        </Button>
      ) : null}
    </>
  );
};

type ScannedProductContentProps = Omit<ScannedProductFormProps, 'product'> & {
  pantryId: string | undefined;
};

/** A product found while its sheet is open takes the place of the name asked. */
const ScannedProductContent: React.FC<ScannedProductContentProps> = ({
  pantryId,
  ...form
}) => {
  const product = useListedProduct(form.row, pantryId);
  return (
    <ScannedProductForm
      key={product.item?.id ?? 'unnamed'}
      product={product}
      {...form}
    />
  );
};

interface ScannedProductSheetProps
  extends Omit<ScannedProductContentProps, 'row'> {
  visible: boolean;
  /** The row being changed, kept after closing so the sheet animates out full. */
  row: ListedProduct | null;
}

/**
 * What a scanned product adds, where it goes, whether the household avoids it,
 * and more about it; for one nobody knows, its name.
 */
export const ScannedProductSheet: React.FC<ScannedProductSheetProps> = ({
  visible,
  row,
  ...content
}) => {
  const isOpen = visible && row !== null;
  const opening = useOpening(isOpen);
  return (
    <Sheet
      mode="form"
      headerFromContent
      visible={isOpen}
      onDismiss={content.onClose}
      // Over the scanner's own screens, which a `switch` would minimize.
      modalOptions={{ stackBehavior: 'push' }}
      contentContainerStyle={styles.content}
    >
      {row ? (
        <ScannedProductContent key={opening?.id} row={row} {...content} />
      ) : null}
    </Sheet>
  );
};

const styles = StyleSheet.create(theme => ({
  content: {
    paddingBottom: theme.spacing.md,
  },
  alerts: {
    marginBottom: theme.layout.stackGap,
  },
}));
