import React, { useRef, useState } from 'react';
import { errorService } from '#services/errorService';
import { alertService } from '#services/alertService';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { UnitPicker } from '#features/pantry/components/UnitPicker';
import { PackageSizeSheet } from '#features/pantry/ui/PackageSizeSheet';
import {
  useOperationUnits,
  type SelectedUnitInfo,
  type PantryOperation,
} from '#features/pantry/hooks/useOperationUnits';
import { useConvertAvailableQuantity } from '#features/pantry/hooks/useConvertAvailableQuantity';
import { useOpening } from '#hooks/ui/useOpening';
import { commonStyles } from '#styles/commonStyles';
import { Text } from '#components/atoms/Text';
import type { UnitLabelSource } from '#utils/formatQuantity';
import { DataStateView } from '#components/organisms/DataStateView';
import type { StackWithUnit } from '#entities/pantryItem/domain/pantryItem';
import { usePantryActionItem } from '#features/pantry/components/modals/usePantryActionItem';
import {
  stackAmountIn,
  stackMeasure,
  withEstimate,
} from '#entities/pantryItem/domain/stackAmount';
import { useUnitIndex } from '#entities/unit/unitData';
import {
  amountLeftOf,
  fullPackagesAfter,
  leftAsRead,
  shownStock,
  snapStock,
} from '#entities/pantryItem/domain/stockDisplay';
import { openPackageOf } from '#entities/pantryItem/domain/openPackage';
import { formatAmountLeft } from '#features/pantry/hooks/usePantryItemTransformation';
import { scopedToBatch } from '#features/pantry/utils/scopedToBatch';
import { shownParts } from '#features/pantry/utils/judgeDeduction';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import type {
  ConvertHere,
  PantryActionSharedState,
  ShownQuantity,
  UsedBatch,
} from '#features/pantry/types';

interface PantryActionModalProps {
  visible: boolean;
  /** Read as the sheet opens; the caller may clear it as the sheet closes. */
  pantryItemId: string | null;
  onClose: () => void;
  unitToggleLabel?: string;
  currentQuantityLabel?: string;
  /** Selects which unit-eligibility query runs. */
  operation: PantryOperation;
  /**
   * An action on this batch alone: what it holds is what is available, to the
   * form as to the line above it.
   */
  batch?: UsedBatch | null;
  /**
   * The action's form: its bar (`PantryActionHeader`) and its fields, mounted
   * fresh for each opening. `pantryItem` is null until the stack is read.
   */
  renderForm: (
    shared: PantryActionSharedState,
    pantryItem: StackWithUnit | null,
  ) => React.ReactNode;
}

/**
 * The sheet the pantry actions (consume, waste, restock) open in. Each opening
 * mounts the stack's frame and the action's form afresh.
 */
export const PantryActionModal: React.FC<PantryActionModalProps> = ({
  visible,
  pantryItemId,
  onClose,
  ...frame
}) => {
  const presented = visible && !!pantryItemId;
  const opening = useOpening(presented, pantryItemId);

  return (
    <Sheet
      mode="form"
      headerFromContent
      visible={presented}
      onDismiss={onClose}
      style={commonStyles.bottomSheetScrollView}
      contentContainerStyle={commonStyles.bottomSheetContent}
    >
      {opening?.payload ? (
        <PantryActionFrame
          key={opening.id}
          pantryItemId={opening.payload}
          {...frame}
        />
      ) : null}
    </Sheet>
  );
};

/** One batch is one package size, so what is left in it says its packages. */
const packagesOfBatch = ({
  quantity,
  netWeight,
  remainingNetWeight,
}: UsedBatch): { held: number; fullPackages: number } => {
  const held =
    netWeight && remainingNetWeight !== null
      ? snapStock(remainingNetWeight / netWeight)
      : quantity;
  return { held, fullPackages: Math.floor(held) };
};

/** What one package holds, with the step its unit is rounded to. */
const sizeOf = (
  value: number | null,
  { netWeightUnit }: Pick<StackWithUnit, 'netWeightUnit'>,
) =>
  value !== null && netWeightUnit ? { value, step: netWeightUnit.step } : null;

type PantryActionFrameProps = Omit<
  PantryActionModalProps,
  'visible' | 'pantryItemId' | 'onClose'
> & { pantryItemId: string };

/**
 * One opening: the stack, read live so a write to it reaches the open sheet,
 * and the unit the action is measured in, around the action's form.
 */
const PantryActionFrame: React.FC<PantryActionFrameProps> = ({
  pantryItemId,
  unitToggleLabel,
  currentQuantityLabel,
  operation,
  batch = null,
  renderForm,
}) => {
  const { t } = useTranslation('pantry');
  const readingSystem = useReadingSystem();
  const units = useUnitIndex();
  const resolvedUnitToggleLabel =
    unitToggleLabel ?? t('pantryAction.useByDefault');
  const resolvedCurrentQuantityLabel =
    currentQuantityLabel ?? t('pantryAction.availableDefault');
  const {
    pantryItem,
    state: itemState,
    retry: retryItem,
  } = usePantryActionItem(pantryItemId);

  const [selectedUnitInfo, setSelectedUnitInfo] =
    useState<SelectedUnitInfo | null>(null);
  const [isSizing, setIsSizing] = useState(false);

  // A row created offline holds a neutral unit with an empty id, which names
  // no unit: an amount picked in none is stated in the stack's own.
  const placeholderOrUnitId = pantryItem?.unit.id;
  const trackingUnitId =
    placeholderOrUnitId === '' ? undefined : placeholderOrUnitId;

  const {
    groups,
    allUnits,
    defaultUnit,
    defaultIncrement,
    defaultCommonFractions,
    loading: unitsLoading,
  } = useOperationUnits({
    pantryItemId: pantryItem?.id,
    trackingUnitId,
    trackingUnitType: pantryItem?.unit.type,
    consumeUnitId: pantryItem?.consumeUnitId,
    operation,
  });

  // The ranked default once it is read, kept until another unit is picked: a
  // later ranking never moves an amount already typed to another unit.
  if (selectedUnitInfo === null && defaultUnit !== null) {
    setSelectedUnitInfo(defaultUnit);
  }

  // Matches the API's lazy init: quantity × netWeight.
  const effectiveNetWeight =
    pantryItem?.remainingNetWeight ??
    (pantryItem?.netWeight != null
      ? pantryItem.quantity * pantryItem.netWeight
      : null);
  const isDualTracked =
    effectiveNetWeight != null && pantryItem?.netWeightUnit != null;

  const trackingQuantity = pantryItem?.quantity ?? 0;
  const trackingUnit: UnitLabelSource = pantryItem?.unit ?? {};

  const fallbackUnit = pantryItem?.netWeightUnit ?? trackingUnit;
  const fallbackUnitId = pantryItem?.netWeightUnit?.id ?? trackingUnitId;
  const activeUnit = selectedUnitInfo?.unit ?? fallbackUnit;
  const activeUnitId = selectedUnitInfo?.unitId ?? fallbackUnitId;
  const isConvertedUnit =
    selectedUnitInfo != null && !selectedUnitInfo.isTrackingUnit;

  // The selected unit's ranked metadata: increment, fractions, dozen factor
  const selectedRankedUnit = allUnits.find(
    u => u.unitId === selectedUnitInfo?.unitId,
  );
  const countFactor = selectedRankedUnit?.countFactor ?? null;
  const estimate = selectedRankedUnit?.estimate ?? null;
  const exactFactor = isDualTracked
    ? null
    : activeUnitId !== undefined && activeUnitId === trackingUnitId
    ? 1
    : countFactor;

  // What is left once `drawn` packages go, as the row will read it; a restock
  // draws a negative amount. The stack's figures move by its own per-package
  // ones, so nothing converts.
  const leftAfter = (drawn: number): ShownQuantity => {
    if (!pantryItem) {
      return {
        quantity: trackingQuantity - drawn,
        unit: trackingUnit,
        isDisplayedAsFraction: null,
      };
    }
    const {
      unit,
      heldQuantity,
      portionUnit,
      portionsPerTrackingUnit,
      remainingPortions,
      netWeight,
      remainingNetWeight,
      netWeightUnit,
    } = pantryItem;
    const held = heldQuantity - drawn;
    const left = amountLeftOf({
      held,
      fullPackages: fullPackagesAfter(
        pantryItem.fullPackages,
        heldQuantity,
        held,
      ),
      shown: shownStock(held, unit, pantryItem.displayUnit),
      trackingType: unit.type,
      commonFractions: unit.commonFractions,
      portions:
        portionUnit && remainingPortions != null && portionsPerTrackingUnit
          ? {
              left: remainingPortions - drawn * portionsPerTrackingUnit,
              unit: portionUnit,
            }
          : null,
      netWeight:
        netWeightUnit && remainingNetWeight != null && netWeight
          ? {
              left: remainingNetWeight - drawn * netWeight,
              unit: netWeightUnit,
            }
          : null,
    });
    return {
      quantity: leftAsRead(left.quantity, left.unit.type),
      unit: left.unit,
      // A dozen reads in fractions; the stack's own unit in its own notation.
      isDisplayedAsFraction:
        left.unit === unit ? unit.isDisplayedAsFraction : null,
    };
  };

  const packagesOfNetWeight = (amount: number) =>
    pantryItem?.netWeight ? amount / pantryItem.netWeight : null;

  const recorded = pantryItem
    ? stackMeasure({
        unitId: pantryItem.unitId,
        size:
          pantryItem.netWeight !== null && pantryItem.netWeightUnit
            ? {
                value: pantryItem.netWeight,
                unitId: pantryItem.netWeightUnit.id,
              }
            : null,
        portions: pantryItem.portionsPerTrackingUnit,
        portionUnitId: pantryItem.portionUnitId,
      })
    : null;
  // The selected unit's estimate stands in for the fact that would convert it.
  const measure =
    recorded && estimate && activeUnitId
      ? withEstimate(recorded, { unitId: activeUnitId, takes: estimate }, units)
      : recorded;
  const convertHere: ConvertHere = (amount, unitId) =>
    measure ? stackAmountIn(amount, unitId, measure, units) : null;

  const { availableInSelectedUnit, availableLoading, conversionUnavailable } =
    useConvertAvailableQuantity({
      pantryItemId: pantryItem?.id,
      selectedUnitId: activeUnitId,
      trackingUnitId,
      availableInTrackingUnit: trackingQuantity,
      convertHere,
      remainingNetWeight: effectiveNetWeight,
      netWeightUnitId: pantryItem?.netWeightUnit?.id,
    });

  const packagesOfOne = batch && packagesOfBatch(batch);
  const openPackage = pantryItem
    ? openPackageOf({
        isContainer: pantryItem.unit.isContainer,
        holdsPortions: pantryItem.portionUnitId !== null,
        ...(packagesOfOne ?? {
          held: pantryItem.heldQuantity,
          fullPackages: pantryItem.fullPackages,
        }),
        size: sizeOf(batch?.netWeight ?? pantryItem.netWeight, pantryItem),
      })
    : null;

  const displayAsFractionOf = (unitId: string | undefined) =>
    unitId === trackingUnitId
      ? pantryItem?.unit.isDisplayedAsFraction ?? null
      : allUnits.find(u => u.unitId === unitId)?.isDisplayedAsFraction ?? null;

  const shared: PantryActionSharedState = {
    selectedUnitInfo,
    setSelectedUnitInfo,
    trackingQuantity,
    trackingUnit,
    trackingUnitId,
    displayAsFractionOf,
    activeUnit,
    activeUnitId,
    isConvertedUnit,
    exactFactor,
    leftAfter,
    convertHere,
    packagesOfNetWeight,
    pantryItemId: pantryItem?.id,
    defaultUnit,
    defaultIncrement: selectedRankedUnit?.defaultIncrement ?? defaultIncrement,
    defaultUnitIncrement: defaultIncrement,
    commonFractions:
      selectedRankedUnit?.commonFractions ?? defaultCommonFractions,
    availableInSelectedUnit,
    availableLoading,
    conversionUnavailable,
    estimate,
    // A size is what one package holds, so only packages with none are asked.
    onEnterSize:
      estimate &&
      pantryItem?.netWeight === null &&
      pantryItem.unit.type === 'COUNT'
        ? () => setIsSizing(true)
        : null,
    remainingNetWeight: effectiveNetWeight,
    netWeightUnit: pantryItem?.netWeightUnit ?? undefined,
    netWeightUnitId: pantryItem?.netWeightUnit?.id,
    isDualTracked,
    portionUnitId: pantryItem?.portionUnitId ?? null,
    openPackage,
  };
  // What the action may take: the batch's, when it is on one.
  const held =
    batch && packagesOfOne && pantryItem
      ? scopedToBatch(shared, batch, {
          batch: packagesOfOne.held,
          stack: pantryItem.heldQuantity,
        })
      : shared;

  return (
    <>
      {!!pantryItem && (
        <>
          {/* Item Info */}
          <View style={commonStyles.bottomSheetItemInfo}>
            <Text role="heading" style={commonStyles.bottomSheetItemName}>
              {pantryItem.name}
            </Text>
            <View style={commonStyles.bottomSheetItemRow}>
              <Text role="body" tone="secondary">
                {resolvedCurrentQuantityLabel}{' '}
              </Text>
              <Text role="bodyStrong">
                {batch
                  ? t(
                      'pantryAction.availableAmount',
                      shownParts(held.leftAfter(0)),
                    )
                  : formatAmountLeft(pantryItem, readingSystem)}
              </Text>
            </View>
          </View>

          {/* Unit Picker */}
          <UnitPicker
            label={resolvedUnitToggleLabel}
            ranked={allUnits}
            groups={groups}
            selectedUnitId={selectedUnitInfo?.unitId}
            onSelect={setSelectedUnitInfo}
            loading={unitsLoading}
          />
        </>
      )}

      {renderForm(held, pantryItem)}
      <PackageSizeSheet
        stack={isSizing ? pantryItem : null}
        onClose={() => setIsSizing(false)}
      />

      {itemState === 'error' || itemState === 'offline' ? (
        <DataStateView state={itemState} onRetry={retryItem} />
      ) : null}
    </>
  );
};

interface PantryActionHeaderProps {
  title: string;
  /** Names the confirm for a screen reader: the action it takes. */
  confirmLabel: string;
  onClose: () => void;
  /**
   * Null while there is no stack to act on. Resolves once the action settles;
   * a throw is a failure no field can hold, said in an alert.
   */
  onConfirm: (() => Promise<unknown>) | null;
}

/** An action form's bar: close, its title, and a confirm that saves once at a time. */
export const PantryActionHeader: React.FC<PantryActionHeaderProps> = ({
  title,
  confirmLabel,
  onClose,
  onConfirm,
}) => {
  const { t } = useTranslation('pantry');
  const submitting = useRef(false);
  const [saving, setSaving] = useState(false);

  const confirm = async (send: () => Promise<unknown>) => {
    if (submitting.current) return;
    submitting.current = true;
    setSaving(true);
    try {
      await send();
    } catch (error) {
      errorService.reportError(error, {
        operation: 'Confirm pantry action',
      });
      alertService.alert(t('labels.error'), t('errors.codes.genericRetry'));
    }
    submitting.current = false;
    setSaving(false);
  };

  return (
    <SheetHeaderSlot>
      <SheetHeader
        title={title}
        onClose={onClose}
        confirm={
          onConfirm
            ? {
                onPress: () => {
                  void confirm(onConfirm);
                },
                accessibilityLabel: confirmLabel,
                loading: saving,
                testID: pantryTestIDs.actionConfirm,
              }
            : undefined
        }
      />
    </SheetHeaderSlot>
  );
};
