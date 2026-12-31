import React, { useState } from 'react';
import { View } from 'react-native';
import {
  Controller,
  useController,
  type Control,
  type UseFormGetValues,
  useWatch,
} from 'react-hook-form';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { AmountInput } from '#components/molecules/AmountInput';
import { FormInput } from '#components/atoms/FormInput';
import { Link } from '#components/atoms/Link';
import { DatePickerField } from '#components/molecules/DatePickerField';
import { ConversionPreview } from '#features/pantry/components/ConversionPreview';
import { PackageContentsFields } from '#features/catalog/ui/PackageContentsFields';
import { useHeldUnitResolver } from '#features/catalog/hooks/useResolveUnit';
import { useRestockForm } from '#features/pantry/hooks/useRestockForm';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { parseFractionalInput } from '#utils/fractionUtils';
import { formatQuantityWithUnit, unitLabel } from '#utils/formatQuantity';
import { packageSizeText } from '#features/pantry/utils/packageSizeText';
import { useConversionPreview } from '#features/pantry/hooks/useConversionPreview';
import { actionConversionOptions } from '#features/pantry/hooks/useQuantityFeedback';
import { useUnitIndex } from '#entities/unit/unitData';
import { statesContents } from '#domain/stockAmount';
import { PantryOperation } from '#features/pantry/hooks/useOperationUnits';
import {
  PantryActionHeader,
  PantryActionModal,
} from '#features/pantry/components/modals/PantryActionModal';
import { Text } from '#components/atoms/Text';
import {
  useCurrencyDecimals,
  usePreferredCurrency,
} from '#hooks/settings/useMoney';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { useToday } from '#hooks/app/useToday';
import { useUsesWithoutAccount } from '#store/useAppStore';
import { estimatedExpiryOf } from '#entities/pantryItem/domain/stackExpiry';
import type {
  PantryItemBatch,
  StackWithUnit,
} from '#entities/pantryItem/domain/pantryItem';
import { countsOwnPackages } from '#features/pantry/domain/restock';
import { unstatedDateText } from '#features/pantry/utils/expiryText';
import {
  newPackage,
  restockAsLastTime,
  totalAfterRestock,
} from '#features/pantry/utils/restockAmounts';
import { RestockPriceFields } from './RestockPriceFields';
import type {
  PantryActionSharedState,
  StatedRestock,
} from '#features/pantry/types';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import type {
  RestockFormContext,
  RestockFormValues,
} from '#features/pantry/utils/restockFormConfig';

interface RestockPantryItemModalProps {
  visible: boolean;
  pantryItemId: string | null;
  /** Why the amount is asked, shown on its field until it is edited. */
  reason?: string;
  onClose: () => void;
  /** Resolves to why the size was refused, which its field says; null once taken. */
  onConfirm: (stated: StatedRestock) => Promise<string | null>;
}

export const RestockPantryItemModal: React.FC<RestockPantryItemModalProps> = ({
  visible,
  pantryItemId,
  reason,
  onClose,
  onConfirm,
}) => {
  const { t } = useTranslation('pantry');
  return (
    <PantryActionModal
      visible={visible}
      pantryItemId={pantryItemId}
      onClose={onClose}
      currentQuantityLabel={t('restockItem.currentLabel')}
      operation={PantryOperation.Restock}
      renderForm={(shared, pantryItem) => (
        <RestockForm
          shared={shared}
          stack={pantryItem}
          reason={reason}
          onClose={onClose}
          onConfirm={onConfirm}
        />
      )}
    />
  );
};

interface RestockFormProps {
  shared: PantryActionSharedState;
  /** Null until it is read. */
  stack: StackWithUnit | null;
  reason: string | undefined;
  onClose: () => void;
  onConfirm: RestockPantryItemModalProps['onConfirm'];
}

const RestockForm: React.FC<RestockFormProps> = ({
  shared,
  stack,
  reason,
  onClose,
  onConfirm,
}) => {
  const { t } = useTranslation('pantry');
  const { control, getValues, isDirty, last, askingSize, askSize, save } =
    useRestockForm({ shared, stack, onDone: onClose, onConfirm });
  useSheetUnsavedInput(isDirty);

  return (
    <>
      <PantryActionHeader
        title={t('jobs.boughtMore')}
        confirmLabel={t('labels.save')}
        onClose={onClose}
        onConfirm={stack ? save : null}
      />
      {stack ? (
        <RestockFields
          control={control}
          getValues={getValues}
          shared={shared}
          stack={stack}
          reason={reason}
          last={last}
          askingSize={askingSize}
          onAskSize={askSize}
        />
      ) : null}
    </>
  );
};

const RestockFields: React.FC<{
  control: Control<RestockFormValues, RestockFormContext>;
  getValues: UseFormGetValues<RestockFormValues>;
  shared: PantryActionSharedState;
  stack: StackWithUnit;
  reason: string | undefined;
  /** The last purchase, if any; undefined where prices are off. */
  last: PantryItemBatch | null | undefined;
  askingSize: boolean;
  onAskSize: () => void;
}> = ({
  control,
  getValues,
  shared,
  stack,
  reason,
  last,
  askingSize,
  onAskSize,
}) => {
  const { t } = useTranslation('pantry');
  const currency = usePreferredCurrency();
  const decimalsOf = useCurrencyDecimals();
  const eachHolds = packageSizeText(stack, useReadingSystem());
  const [noting, setNoting] = useState(false);
  const {
    field: { ref: amountRef, ...amount },
    fieldState: amountState,
  } = useController({
    control,
    name: 'quantityInput',
  });
  const typedAmount = parseFractionalInput(amount.value);
  const [sizeInput, sizeUnitDisplay, sizeUnitId, sizeUnitType] = useWatch({
    control,
    name: ['sizeInput', 'sizeUnitDisplay', 'sizeUnitId', 'sizeUnitType'],
  });
  const units = useUnitIndex();
  const holds = newPackage(
    shared,
    { sizeInput, sizeUnitDisplay, sizeUnitId, sizeUnitType },
    units,
  );
  const addAmount =
    typedAmount === null ? null : typedAmount * (holds.pack?.quantity ?? 1);

  // For dual-tracked items, show conversion to net weight unit (e.g. cups → grams)
  const conversion = useConversionPreview(
    actionConversionOptions(addAmount, shared),
  );

  const newQuantity = totalAfterRestock(addAmount, holds, {
    shared,
    units,
    converted: conversion.convertedValue,
  });
  const asLastTime = restockAsLastTime(last, addAmount, holds, shared, {
    code: currency,
    decimals: decimalsOf(currency),
  });

  const countsPackages = countsOwnPackages(shared.selectedUnitInfo);
  const isCounted =
    (shared.selectedUnitInfo?.unitType ?? stack.unit.type) === 'COUNT';
  const unitName = unitLabel(
    shared.activeUnit,
    isCounted ? { form: 'name', quantity: 2 } : undefined,
  );

  return (
    <>
      <AmountInput
        ref={amountRef}
        label={t(isCounted ? 'stockCount.howMany' : 'stockCount.howMuch', {
          unit: unitName,
        })}
        value={amount.value}
        onChangeText={amount.onChange}
        unit={shared.activeUnitInfo}
        wholeOne={
          countsPackages && statesContents({ unitType: 'COUNT', sizeInput })
            ? 1
            : shared.wholeOne
        }
        error={
          amountState.error?.message ??
          (amountState.isDirty ? undefined : reason)
        }
        testID={pantryTestIDs.restockQuantity}
        says={
          newQuantity === null
            ? null
            : t('restockItem.willHave', {
                amount: formatQuantityWithUnit(
                  newQuantity.quantity,
                  newQuantity.unit,
                ),
              })
        }
      >
        {shared.isConvertedUnit ? (
          <ConversionPreview
            previewText={conversion.previewText}
            loading={conversion.previewLoading}
          />
        ) : null}
      </AmountInput>

      {!countsPackages ? null : askingSize ? (
        <SizeFields control={control} getValues={getValues} />
      ) : (
        <View style={styles.size}>
          {eachHolds ? (
            <Text role="body" tone="secondary">
              {t('restockItem.eachHolds', { size: eachHolds })}
            </Text>
          ) : null}
          <Link testID={pantryTestIDs.restockDifferentSize} onPress={onAskSize}>
            {t('restockItem.differentSize')}
          </Link>
        </View>
      )}

      <Controller
        control={control}
        name="expiresAt"
        render={({ field }) => (
          <RestockDate
            stack={stack}
            value={field.value}
            onChange={field.onChange}
          />
        )}
      />

      {last === undefined ? null : (
        <RestockPriceFields
          control={control}
          asLastTime={asLastTime}
          lastStore={last?.store ?? null}
        />
      )}

      {noting ? (
        <Controller
          control={control}
          name="notes"
          render={({ field }) => (
            <FormInput
              ref={field.ref}
              label={t('stockCount.note')}
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              autoFocus
              testID={pantryTestIDs.restockNote}
            />
          )}
        />
      ) : (
        <Link
          onPress={() => setNoting(true)}
          testID={pantryTestIDs.restockAddNote}
        >
          {t('stockCount.addNote')}
        </Link>
      )}
    </>
  );
};

/**
 * When what was bought expires: a day the person gives, else the estimate the
 * server makes, shown where its item says how long it keeps. A phone with no
 * account has no one to estimate it.
 */
const RestockDate: React.FC<{
  stack: StackWithUnit;
  value: Date | null;
  onChange: (date: Date | null) => void;
}> = ({ stack, value, onChange }) => {
  const { t } = useTranslation('pantry');
  const withoutAccount = useUsesWithoutAccount();
  const estimate = estimatedExpiryOf(stack, useToday());
  return (
    <DatePickerField
      presentation="row"
      label={t('stockCount.expires')}
      value={value}
      onChange={onChange}
      placeholder={unstatedDateText(estimate, withoutAccount, t)}
      minimumDate={new Date()}
      clearable
      testID={pantryTestIDs.restockDate}
    />
  );
};

/** What each new package holds, for a restock in packages of another size. */
const SizeFields: React.FC<{
  control: Control<RestockFormValues, RestockFormContext>;
  getValues: UseFormGetValues<RestockFormValues>;
}> = ({ control, getValues }) => {
  const { t } = useTranslation('pantry');
  const { pickedOrHeld } = useHeldUnitResolver();
  // The whole-packages and unit rules read the size; a change to the size or
  // its unit also answers a refusal of it.
  const {
    field: { ref: sizeRef, ...size },
    fieldState: sizeState,
  } = useController({
    control,
    name: 'sizeInput',
    rules: { deps: ['quantityInput', 'sizeUnitId'] },
  });
  const { field: sizeUnitDisplay } = useController({
    control,
    name: 'sizeUnitDisplay',
    rules: { deps: ['sizeInput'] },
  });
  const { field: sizeUnitId, fieldState: sizeUnitState } = useController({
    control,
    name: 'sizeUnitId',
    rules: { deps: ['sizeInput'] },
  });
  const { field: sizeUnitType } = useController({
    control,
    name: 'sizeUnitType',
  });

  return (
    <PackageContentsFields
      variant="modal"
      sizeRef={sizeRef}
      size={size.value}
      onSizeChange={size.onChange}
      sizeError={sizeState.error?.message}
      sizePlaceholder={
        sizeUnitType.value === 'COUNT' ? t('labels.eG6') : undefined
      }
      unit={sizeUnitDisplay.value}
      onUnitChange={sizeUnitDisplay.onChange}
      onUnitSelected={(unitId, _name, unitType) => {
        // A keystroke drops the pick, leaving the held unit the text names.
        const named = pickedOrHeld(
          unitId,
          unitType,
          getValues('sizeUnitDisplay'),
        );
        sizeUnitId.onChange(named.id);
        sizeUnitType.onChange(named.type);
      }}
      unitError={sizeUnitState.error?.message}
    />
  );
};

const styles = StyleSheet.create(theme => ({
  size: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: theme.spacing.sm,
  },
}));
