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
import { FractionInput } from '#components/molecules/FractionInput';
import { FormInput } from '#components/atoms/FormInput';
import { Link } from '#components/atoms/Link';
import { DatePickerField } from '#components/molecules/DatePickerField';
import { ConversionPreview } from '#features/pantry/components/ConversionPreview';
import { FractionQuickSelect } from '#features/pantry/components/FractionQuickSelect';
import { PackageContentsFields } from '#features/pantry/ui/PackageContentsFields';
import {
  useHeldUnitResolver,
  useResolveUnit,
} from '#features/catalog/hooks/useResolveUnit';
import { useExpiryPlaceholder } from '#features/catalog/ui/useExpiryPlaceholder';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { parseFractionalInput } from '#utils/fractionUtils';
import {
  formatQuantityForInput,
  formatQuantityWithUnit,
} from '#utils/formatQuantity';
import { useConversionPreview } from '#features/pantry/hooks/useConversionPreview';
import { actionConversionOptions } from '#features/pantry/hooks/useQuantityFeedback';
import { inCountedUnit } from '#entities/pantryItem/domain/stockDisplay';
import { piecesHeld } from '#entities/unit/domain/piecesHeld';
import { useUnitIndex, type UnitIndex } from '#entities/unit/unitData';
import {
  restockContentsOf,
  type PackageContentsValues,
  type RestockContents,
} from '#domain/stockAmount';
import { statedContents } from '#utils/packageContents';
import { commonStyles } from '#styles/commonStyles';
import { PantryOperation } from '#features/pantry/hooks/useOperationUnits';
import {
  PantryActionHeader,
  PantryActionModal,
} from '#features/pantry/components/modals/PantryActionModal';
import { Text } from '#components/atoms/Text';
import { localizeNumericHint } from '#utils/formatters/number';
import {
  parseMoneyInput,
  reportValidationErrors,
} from '#utils/validation/common';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import type {
  PantryActionSharedState,
  ShownQuantity,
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
  onConfirm: (
    quantity: number,
    quantityInput: string,
    notes: string,
    unitId?: string,
    costPerUnit?: number,
    totalCost?: number,
    expiresAt?: Date | null,
    contents?: RestockContents | null,
  ) => Promise<string | null>;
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

export const RestockPantryItemModal: React.FC<RestockPantryItemModalProps> = ({
  visible,
  pantryItemId,
  reason,
  onClose,
  onConfirm,
}) => {
  const { t } = useTranslation();
  return (
    <PantryActionModal
      visible={visible}
      pantryItemId={pantryItemId}
      onClose={onClose}
      unitToggleLabel={t('restockItem.restockBy')}
      currentQuantityLabel={t('restockItem.currentLabel')}
      operation={PantryOperation.Restock}
      renderForm={(shared, pantryItem) => (
        <RestockForm
          shared={shared}
          ready={!!pantryItem}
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
  /** The stack is read, so there is something to restock. */
  ready: boolean;
  reason: string | undefined;
  onClose: () => void;
  onConfirm: RestockPantryItemModalProps['onConfirm'];
}

const RestockForm: React.FC<RestockFormProps> = ({
  shared,
  ready,
  reason,
  onClose,
  onConfirm,
}) => {
  const { t } = useTranslation();
  const asksCost = useBudgetAndPricesEnabled();
  const [askingSize, setAskingSize] = useState(false);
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
    // Off, the cost fields are hidden: they send nothing.
    const paid = (input: string) =>
      asksCost ? parseMoneyInput(input) ?? undefined : undefined;
    const costPerPackage = paid(values.costPerUnitInput);
    // Pass the quantity and unit directly — the backend handles conversion
    const answer = onConfirm(
      quantity * each,
      values.quantityInput,
      values.notes,
      shared.activeUnitId,
      costPerPackage === undefined ? undefined : costPerPackage / each,
      paid(values.totalCostInput),
      values.expiresAt,
      contents && restockContentsOf(contents, shared.portionUnitId),
    );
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
        title={t('restockItem.title')}
        confirmLabel={t('labels.restock')}
        onClose={onClose}
        onConfirm={
          ready ? () => adoptTypedSizeUnit().then(() => validate()) : null
        }
      />
      {ready ? (
        <RestockFields
          control={control}
          getValues={getValues}
          shared={shared}
          reason={reason}
          asksCost={asksCost}
          askingSize={askingSize}
          onAskSize={() => setAskingSize(true)}
        />
      ) : null}
    </>
  );
};

const RestockFields: React.FC<{
  control: Control<RestockFormValues, RestockFormContext>;
  getValues: UseFormGetValues<RestockFormValues>;
  shared: PantryActionSharedState;
  reason: string | undefined;
  asksCost: boolean;
  askingSize: boolean;
  onAskSize: () => void;
}> = ({
  control,
  getValues,
  shared,
  reason,
  asksCost,
  askingSize,
  onAskSize,
}) => {
  const { t } = useTranslation();
  const expiryPlaceholder = useExpiryPlaceholder();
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
  const { pack } = newPackage(
    shared,
    { sizeInput, sizeUnitDisplay, sizeUnitId, sizeUnitType },
    useUnitIndex(),
  );
  const addAmount =
    typedAmount === null ? null : typedAmount * (pack?.quantity ?? 1);

  // For dual-tracked items, show conversion to net weight unit (e.g. cups → grams)
  const conversion = useConversionPreview(
    actionConversionOptions(addAmount, shared),
  );

  // The new total reads as the row will, whatever unit it was typed in. With no
  // package size to count by, it stays in the unit the amount converted to.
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
      );
    } else if (!shared.isConvertedUnit) {
      newQuantity = shared.leftAfter(-addAmount);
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
      // What is available was converted from the tracking quantity.
      newQuantity = shared.leftAfter(
        -(addAmount / shared.availableInSelectedUnit) * shared.trackingQuantity,
      );
    } else if (shared.availableInSelectedUnit === 0) {
      newQuantity = inUnit(addAmount, shared.activeUnit);
    }
  }

  return (
    <>
      {/* Quantity Input */}
      <View style={styles.quantity}>
        <FractionInput
          ref={amountRef}
          label={t('restockItem.quantityToAdd')}
          value={amount.value}
          onChangeText={amount.onChange}
          required
          error={
            amountState.error?.message ??
            (amountState.isDirty ? undefined : reason)
          }
        />
        {newQuantity !== null || shared.isConvertedUnit ? (
          <View style={commonStyles.bottomSheetInfoRow}>
            {newQuantity !== null ? (
              <Text role="label" tone="accent" style={styles.newQuantityText}>
                {t('restockItem.newQuantityPrefix')}
                {formatQuantityWithUnit(newQuantity.quantity, newQuantity.unit)}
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
            isDisplayedAsFraction
          />
        ) : null}
      </View>

      {!countedInOwnUnit(shared) ? null : askingSize ? (
        <SizeFields control={control} getValues={getValues} />
      ) : (
        <Link testID={pantryTestIDs.restockDifferentSize} onPress={onAskSize}>
          {t('restockItem.differentSize')}
        </Link>
      )}

      {/* Cost Tracking */}
      {asksCost ? (
        <View style={styles.costRow}>
          <View style={styles.costField}>
            <Controller
              control={control}
              name="costPerUnitInput"
              render={({ field, fieldState }) => (
                <FormInput
                  ref={field.ref}
                  label={t('restockItem.costPerUnit')}
                  value={field.value}
                  onChangeText={field.onChange}
                  placeholder={localizeNumericHint('0.00')}
                  keyboardType="decimal-pad"
                  error={fieldState.error?.message}
                />
              )}
            />
          </View>
          <View style={styles.costField}>
            <Controller
              control={control}
              name="totalCostInput"
              render={({ field, fieldState }) => (
                <FormInput
                  ref={field.ref}
                  label={t('labels.totalPaid')}
                  value={field.value}
                  onChangeText={field.onChange}
                  placeholder={localizeNumericHint('0.00')}
                  keyboardType="decimal-pad"
                  error={fieldState.error?.message}
                />
              )}
            />
          </View>
        </View>
      ) : null}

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
            placeholder={t('restockItem.notesPlaceholder')}
            multiline
            numberOfLines={3}
          />
        )}
      />

      {/* Expiration Date */}
      <Controller
        control={control}
        name="expiresAt"
        render={({ field }) => (
          <DatePickerField
            label={t('labels.expirationDate')}
            value={field.value}
            onChange={field.onChange}
            placeholder={expiryPlaceholder}
            minimumDate={new Date()}
          />
        )}
      />
    </>
  );
};

/** What each new package holds, for a restock in packages of another size. */
const SizeFields: React.FC<{
  control: Control<RestockFormValues, RestockFormContext>;
  getValues: UseFormGetValues<RestockFormValues>;
}> = ({ control, getValues }) => {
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
  costRow: {
    flexDirection: 'row',
    gap: theme.spacing.md,
  },
  costField: {
    flex: 1,
  },
  // The row already spaces its children; a top margin here doubles the gap.
  newQuantityText: {
    marginTop: 0,
  },
}));
