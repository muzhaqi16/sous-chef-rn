import React, { useState } from 'react';
import { View } from 'react-native';
import {
  Controller,
  useController,
  useForm,
  type Control,
  type UseFormGetValues,
  useWatch,
} from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { EditableCounter } from '#components/molecules/EditableCounter';
import { FractionInput } from '#components/molecules/FractionInput';
import { FormInput } from '#components/atoms/FormInput';
import { Link } from '#components/atoms/Link';
import { DatePickerField } from '#components/molecules/DatePickerField';
import { ConversionPreview } from '#features/pantry/components/ConversionPreview';
import { FractionQuickSelect } from '#features/pantry/components/FractionQuickSelect';
import { PackageContentsFields } from '#features/catalog/ui/PackageContentsFields';
import {
  useHeldUnitResolver,
  useResolveUnit,
} from '#features/catalog/hooks/useResolveUnit';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { parseFractionalInput } from '#utils/fractionUtils';
import {
  formatQuantityForInput,
  formatQuantityWithUnit,
  unitLabel,
} from '#utils/formatQuantity';
import { packageSizeText } from '#features/pantry/utils/packageSizeText';
import { useConversionPreview } from '#features/pantry/hooks/useConversionPreview';
import { actionConversionOptions } from '#features/pantry/hooks/useQuantityFeedback';
import { inCountedUnit } from '#entities/pantryItem/domain/stockDisplay';
import type { PackageInside } from '#entities/pantryItem/domain/packages';
import { quantityIn } from '#entities/unit/domain/conversion';
import { piecesHeld } from '#entities/unit/domain/piecesHeld';
import { useUnitIndex, type UnitIndex } from '#entities/unit/unitData';
import {
  restockContentsOf,
  type PackageContents,
  type PackageContentsValues,
} from '#domain/stockAmount';
import { statedContents } from '#utils/packageContents';
import { commonStyles } from '#styles/commonStyles';
import { PantryOperation } from '#features/pantry/hooks/useOperationUnits';
import {
  PantryActionHeader,
  PantryActionModal,
} from '#features/pantry/components/modals/PantryActionModal';
import { Text } from '#components/atoms/Text';
import {
  parseMoneyInput,
  reportValidationErrors,
} from '#utils/validation/common';
import { usePreferredCurrency } from '#hooks/settings/useMoney';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { useToday } from '#hooks/app/useToday';
import { useUsesWithoutAccount } from '#store/useAppStore';
import { formatMonthDayYear } from '#utils/formatters/date';
import { fromDateKey, toDateKey } from '#domain/dateKey';
import { estimatedExpiryOf } from '#entities/pantryItem/domain/stackExpiry';
import type {
  PantryItemBatch,
  StackWithUnit,
} from '#entities/pantryItem/domain/pantryItem';
import { usePantryItemBatches } from '#entities/pantryItem/pantryItemData';
import {
  lastPurchaseOf,
  totalAsLastTime,
} from '#features/pantry/domain/lastPurchase';
import { RestockPriceFields } from './RestockPriceFields';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import type {
  PantryActionSharedState,
  ShownQuantity,
  StatedRestock,
} from '#features/pantry/types';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import {
  restockDefaults,
  restockSchema,
  type RestockFormContext,
  type RestockFormValues,
} from './restockFormConfig';

interface RestockPantryItemModalProps {
  visible: boolean;
  pantryItemId: string | null;
  /** Why the amount is asked, shown on its field until it is edited. */
  reason?: string;
  onClose: () => void;
  /** Resolves to why the size was refused, which its field says; null once taken. */
  onConfirm: (stated: StatedRestock) => Promise<string | null>;
}

/** The server sizes only packages counted in the stack's own unit. */
const countedInOwnUnit = ({ selectedUnitInfo }: PantryActionSharedState) =>
  selectedUnitInfo?.isTrackingUnit === true &&
  selectedUnitInfo.unitType === 'COUNT';

/** What each new package is stated to hold, and how much of the stack's own unit that is. */
function newPackage(
  shared: PantryActionSharedState,
  size: Omit<PackageContentsValues, 'unitType'>,
  units: UnitIndex,
) {
  const contents = countedInOwnUnit(shared)
    ? statedContents({ ...size, unitType: 'COUNT' })
    : null;
  return {
    contents,
    pack: contents && piecesHeld(contents, shared.activeUnitId, units),
  };
}

/** What a new package holds, in the units the stack states its own in. */
function insideOne(
  { amount: quantity, unitId }: PackageContents,
  { portionUnitId, netWeightUnitId }: PantryActionSharedState,
  units: UnitIndex,
): PackageInside {
  const inUnit = (id: string | null | undefined) =>
    id ? quantityIn({ quantity, unitId }, id, units) : null;
  return { pieces: inUnit(portionUnitId), weight: inUnit(netWeightUnitId) };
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
  const asksCost = useBudgetAndPricesEnabled();
  const [askingSize, setAskingSize] = useState(false);
  // A size differs by its figure: the unit is the one the stack is sized in.
  const askSize = () => {
    const unit = stack?.portionUnit ?? stack?.netWeightUnit;
    if (unit) {
      setValue('sizeUnitDisplay', unitLabel(unit));
      setValue('sizeUnitId', unit.id);
      setValue('sizeUnitType', unit.type);
    }
    setAskingSize(true);
  };
  const countsPackages = countedInOwnUnit(shared);
  const units = useUnitIndex();
  const {
    control,
    handleSubmit,
    getValues,
    setValue,
    setError,
    formState: { isDirty },
  } = useForm<RestockFormValues, RestockFormContext>({
    resolver: yupResolver(restockSchema),
    defaultValues: restockDefaults,
    context: { countsPackages },
  });
  useSheetUnsavedInput(isDirty);
  const last = lastPurchaseOf(usePantryItemBatches(stack?.id ?? null));

  // A size unit typed and not picked goes as the unit it names; the API is
  // asked for a spelling the device does not hold.
  const { unitToAdopt } = useResolveUnit();
  const adoptTypedSizeUnit = async () => {
    const typed = getValues();
    const sizeUnit = await unitToAdopt(typed.sizeUnitDisplay, typed.sizeUnitId);
    if (!sizeUnit) return;
    setValue('sizeUnitId', sizeUnit.id);
    setValue('sizeUnitType', sizeUnit.type);
    setValue('sizeUnitDisplay', sizeUnit.label);
  };

  const validate = handleSubmit(async values => {
    const quantity = parseFractionalInput(values.quantityInput);
    if (quantity === null) return;
    const { contents: stated, pack } = newPackage(shared, values, units);
    // Packs of the stack's own unit are an amount in it, with no size to refuse.
    const contents = pack ? null : stated;
    const each = pack?.quantity ?? 1;
    // Off, the price is hidden: it sends nothing.
    const totalPaid = asksCost
      ? parseMoneyInput(values.totalCostInput) ?? null
      : null;
    // Pass the quantity and unit directly — the backend handles conversion
    const answer = onConfirm({
      quantity: quantity * each,
      unitId: shared.activeUnitId,
      contents: contents && restockContentsOf(contents, shared.portionUnitId),
      totalPaid,
      storeId:
        totalPaid === null ? undefined : (values.store ?? last?.store)?.id,
      expiresOn: values.expiresAt && toDateKey(values.expiresAt),
      notes: values.notes,
    });
    if (!contents) {
      onClose();
      await answer;
      return;
    }
    // The sheet closes on success; a refusal stays to say why on the field.
    const refusal = await answer;
    if (refusal !== null) {
      setError('sizeInput', { type: 'server', message: refusal });
    }
  }, reportValidationErrors);

  return (
    <>
      <PantryActionHeader
        title={t('jobs.boughtMore')}
        confirmLabel={t('labels.save')}
        onClose={onClose}
        onConfirm={
          stack ? () => adoptTypedSizeUnit().then(() => validate()) : null
        }
      />
      {stack ? (
        <RestockFields
          control={control}
          getValues={getValues}
          shared={shared}
          stack={stack}
          reason={reason}
          last={asksCost ? last : undefined}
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
  const { contents, pack } = newPackage(
    shared,
    { sizeInput, sizeUnitDisplay, sizeUnitId, sizeUnitType },
    units,
  );
  const addAmount =
    typedAmount === null ? null : typedAmount * (pack?.quantity ?? 1);

  // For dual-tracked items, show conversion to net weight unit (e.g. cups → grams)
  const conversion = useConversionPreview(
    actionConversionOptions(addAmount, shared),
  );

  // The new total reads as the row will, whatever unit it was typed in. With no
  // package size to count by, it stays in the unit the amount converted to.
  const each = pack ? null : contents && insideOne(contents, shared, units);
  let newQuantity: ShownQuantity | null = null;
  if (addAmount !== null && !isNaN(addAmount)) {
    const converted = conversion.convertedValue;
    const inUnit = (quantity: number, unit: ShownQuantity['unit']) => ({
      quantity,
      unit,
      isDisplayedAsFraction: null,
    });
    if (shared.exactFactor !== null) {
      // The tracking unit or a dozen of it: no conversion.
      newQuantity = shared.leftAfter(
        -inCountedUnit(addAmount, shared.exactFactor),
        each,
      );
    } else if (!shared.isConvertedUnit) {
      newQuantity = shared.leftAfter(-addAmount, each);
    } else if (shared.isDualTracked) {
      const added =
        converted == null ? null : shared.packagesOfNetWeight(converted);
      if (added !== null) {
        newQuantity = shared.leftAfter(-added);
      } else if (
        converted != null &&
        shared.remainingNetWeight != null &&
        shared.netWeightUnit !== undefined
      ) {
        newQuantity = inUnit(
          shared.remainingNetWeight + converted,
          shared.netWeightUnit,
        );
      }
    } else if (shared.availableInSelectedUnit) {
      // New stock comes in the stack's own packages; what the device can't
      // convert is judged by what is available, converted by the server.
      const added =
        shared.activeUnitId === undefined || shared.trackingUnitId === undefined
          ? null
          : shared.convertHere(
              { quantity: addAmount, unitId: shared.activeUnitId },
              shared.trackingUnitId,
            );
      newQuantity = shared.leftAfter(
        -(
          added ??
          (addAmount / shared.availableInSelectedUnit) * shared.trackingQuantity
        ),
      );
    } else if (shared.availableInSelectedUnit === 0) {
      newQuantity = inUnit(addAmount, shared.activeUnit);
    }
  }

  // A package of a size of its own has no price to go by.
  const asLastTime =
    last && addAmount && (!contents || pack)
      ? totalAsLastTime(
          last,
          unitId =>
            shared.activeUnitId === undefined
              ? null
              : shared.convertHere(
                  { quantity: addAmount, unitId: shared.activeUnitId },
                  unitId,
                ),
          currency,
        )
      : null;

  const isCounted =
    (shared.selectedUnitInfo?.unitType ?? stack.unit.type) === 'COUNT';
  const amountField = {
    ref: amountRef,
    value: amount.value,
    onChangeText: amount.onChange,
    error:
      amountState.error?.message ?? (amountState.isDirty ? undefined : reason),
    testID: pantryTestIDs.restockQuantity,
  };

  return (
    <>
      <View style={styles.quantity}>
        {isCounted ? (
          <EditableCounter
            {...amountField}
            label={t('stockCount.howMany', {
              unit: unitLabel(shared.activeUnit, { form: 'name', quantity: 2 }),
            })}
          />
        ) : (
          <FractionInput
            {...amountField}
            label={t('stockCount.howMuch', {
              unit: unitLabel(shared.activeUnit),
            })}
          />
        )}
        {newQuantity !== null || shared.isConvertedUnit ? (
          <View style={commonStyles.bottomSheetInfoRow}>
            {newQuantity !== null ? (
              <Text role="label" tone="accent">
                {t('restockItem.willHave', {
                  amount: formatQuantityWithUnit(
                    newQuantity.quantity,
                    newQuantity.unit,
                  ),
                })}
              </Text>
            ) : null}
            {shared.isConvertedUnit ? (
              <ConversionPreview
                previewText={conversion.previewText}
                loading={conversion.previewLoading}
                confidence={conversion.confidence}
              />
            ) : null}
          </View>
        ) : null}
        {shared.commonFractions != null && shared.commonFractions.length > 0 ? (
          <FractionQuickSelect
            fractions={shared.commonFractions}
            onSelect={value => amount.onChange(formatQuantityForInput(value))}
            selectedValue={typedAmount ?? undefined}
            unit={shared.activeUnit}
          />
        ) : null}
      </View>

      {!countedInOwnUnit(shared) ? null : askingSize ? (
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
  const unstated = () => {
    if (withoutAccount) return t('stockCount.noDate');
    return estimate
      ? t('restockItem.estimatedDate', {
          date: formatMonthDayYear(fromDateKey(estimate)),
        })
      : t('restockItem.willEstimate');
  };
  return (
    <DatePickerField
      presentation="row"
      label={t('stockCount.expires')}
      value={value}
      onChange={onChange}
      placeholder={unstated()}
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
  // The field and the feedback on what it holds read as one block.
  quantity: {
    gap: theme.spacing.sm,
  },
  size: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: theme.spacing.sm,
  },
}));
