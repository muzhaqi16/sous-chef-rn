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
import { quantityIn } from '#entities/unit/domain/conversion';
import {
  areOneSize,
  insideAfter,
  insideAtShare,
  type PackageInside,
  type StockInside,
} from '#entities/pantryItem/domain/packages';
import {
  stackAmountIn,
  stackHeldIn,
  stackMeasure,
  withEstimate,
} from '#entities/pantryItem/domain/stackAmount';
import { useUnitIndex } from '#entities/unit/unitData';
import {
  amountLeftOf,
  fullPackagesAfter,
  leftAsRead,
  shownStock,
} from '#entities/pantryItem/domain/stockDisplay';
import { openPackageOf } from '#entities/pantryItem/domain/openPackage';
import { formatAmountLeft } from '#features/pantry/hooks/usePantryItemTransformation';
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
  currentQuantityLabel,
  operation,
  batch = null,
  renderForm,
}) => {
  const { t } = useTranslation('pantry');
  const readingSystem = useReadingSystem();
  const units = useUnitIndex();
  const resolvedCurrentQuantityLabel =
    currentQuantityLabel ?? t('pantryAction.availableDefault');
  const {
    pantryItem,
    stock,
    packages,
    purchases,
    state: itemState,
    retry: retryItem,
  } = usePantryActionItem(pantryItemId, batch);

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
    stock?.remainingNetWeight ??
    (stock?.netWeight != null ? stock.quantity * stock.netWeight : null);
  const isDualTracked =
    effectiveNetWeight != null && pantryItem?.netWeightUnit != null;

  const trackingQuantity = stock?.quantity ?? 0;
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
  const ownFactor =
    activeUnitId !== undefined && activeUnitId === trackingUnitId
      ? 1
      : countFactor;
  const exactFactor = isDualTracked ? null : ownFactor;

  // What the stock holds after the action, as the row will read it.
  const asShown = (
    stack: StackWithUnit,
    { held, pieces, weight }: StockInside,
  ): ShownQuantity => {
    const { unit, heldQuantity, portionUnit, netWeightUnit } = stack;
    const left = amountLeftOf({
      held,
      fullPackages: fullPackagesAfter(stack.fullPackages, heldQuantity, held),
      shown: shownStock(held, unit, stack.displayUnit),
      trackingType: unit.type,
      commonFractions: unit.commonFractions,
      portions:
        portionUnit && pieces !== null
          ? { left: pieces, unit: portionUnit }
          : null,
      netWeight:
        netWeightUnit && weight !== null
          ? { left: weight, unit: netWeightUnit }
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

  const inOwnUnit = (quantity: number): ShownQuantity => ({
    quantity,
    unit: trackingUnit,
    isDisplayedAsFraction: null,
  });
  const leftAfter = (
    drawn: number,
    each?: PackageInside | null,
  ): ShownQuantity =>
    stock
      ? asShown(stock, insideAfter(stock, drawn, purchases, each))
      : inOwnUnit(-drawn);
  const leftAtShare = (share: number): ShownQuantity =>
    stock
      ? asShown(stock, insideAtShare(stock, share, purchases))
      : inOwnUnit(0);

  const packagesOfNetWeight = (amount: number) =>
    stock?.netWeight ? amount / stock.netWeight : null;

  const recorded = stock
    ? stackMeasure({
        unitId: stock.unitId,
        size:
          stock.netWeight !== null && stock.netWeightUnit
            ? { value: stock.netWeight, unitId: stock.netWeightUnit.id }
            : null,
        portions: stock.portionsPerTrackingUnit,
        portionUnitId: stock.portionUnitId,
      })
    : null;
  // The selected unit's estimate stands in for the fact that would convert it.
  const measure =
    recorded && estimate && activeUnitId
      ? withEstimate(recorded, { unitId: activeUnitId, takes: estimate }, units)
      : recorded;
  // Only what a package holds relates the two: it says so where all hold as much.
  const basisUnitId = isDualTracked
    ? pantryItem.netWeightUnit.id
    : trackingUnitId;
  const one = activeUnitId ? { quantity: 1, unitId: activeUnitId } : null;
  const isByPackage =
    !!one &&
    !!basisUnitId &&
    !!recorded &&
    quantityIn(one, basisUnitId, units) === null &&
    stackAmountIn(one, basisUnitId, recorded, units) !== null;
  const isSizeKnown = !stock || !isByPackage || areOneSize(stock, purchases);
  const convertHere: ConvertHere = (amount, unitId) =>
    measure ? stackAmountIn(amount, unitId, measure, units) : null;

  const { availableInSelectedUnit, availableLoading, conversionUnavailable } =
    useConvertAvailableQuantity({
      pantryItemId: pantryItem?.id,
      selectedUnitId: activeUnitId,
      trackingUnitId,
      availableInTrackingUnit: trackingQuantity,
      heldHere:
        stock && activeUnitId ? stackHeldIn(stock, activeUnitId, units) : null,
      convertHere,
      remainingNetWeight: effectiveNetWeight,
      netWeightUnitId: pantryItem?.netWeightUnit?.id,
    });

  const openPackage =
    stock && packages && stock.unit.type === 'COUNT'
      ? openPackageOf({
          held: stock.heldQuantity,
          fullPackages: stock.fullPackages,
          started: packages.started,
          size:
            packages.size !== null && stock.netWeightUnit
              ? { value: packages.size, step: stock.netWeightUnit.step }
              : null,
        })
      : null;

  const displayAsFractionOf = (unitId: string | undefined) => {
    const ranked = allUnits.find(unit => unit.unitId === unitId);
    const [unit, type] =
      unitId === trackingUnitId
        ? [pantryItem?.unit, pantryItem?.unit.type]
        : [ranked, ranked?.unitType];
    // A count reads in fractions whatever its unit says, as on the item's page.
    return type === 'COUNT' || (unit?.isDisplayedAsFraction ?? null);
  };

  const shared: PantryActionSharedState = {
    selectedUnitInfo,
    setSelectedUnitInfo,
    trackingQuantity,
    trackingUnit,
    trackingUnitId,
    displayAsFractionOf,
    activeUnit,
    activeUnitId,
    activeUnitInfo: units.get(activeUnitId ?? '') ?? null,
    isConvertedUnit,
    exactFactor,
    ownFactor,
    isSizeKnown,
    leftAfter,
    leftAtShare,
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
    isPackaged:
      !!stock &&
      (stock.unit.isContainer ||
        stock.netWeight !== null ||
        stock.portionUnitId !== null),
  };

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
                  ? t('pantryAction.availableAmount', shownParts(leftAfter(0)))
                  : formatAmountLeft(pantryItem, readingSystem)}
              </Text>
            </View>
          </View>

          {/* Unit Picker */}
          <UnitPicker
            label={t('pantryAction.countIn')}
            ranked={allUnits}
            groups={groups}
            selectedUnitId={selectedUnitInfo?.unitId}
            onSelect={setSelectedUnitInfo}
            loading={unitsLoading}
          />
        </>
      )}

      {renderForm(shared, pantryItem)}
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
