import { useState } from 'react';
import { isPackaged, openOneOf } from '#entities/pantryItem/domain/openPackage';
import {
  areOneSize,
  insideAfter,
  insideAtShare,
  type PackageInside,
} from '#entities/pantryItem/domain/packages';
import {
  stackAmountIn,
  stackHeldIn,
  stackMeasure,
  wholeOneIn,
  withEstimate,
} from '#entities/pantryItem/domain/stackAmount';
import { stockLeft } from '#entities/pantryItem/domain/stockLeft';
import { useUnitIndex } from '#entities/unit/unitData';
import type {
  ConvertHere,
  PantryActionSharedState,
  ShownQuantity,
  UsedBatch,
} from '#features/pantry/types';
import type { UnitLabelSource } from '#utils/formatQuantity';
import { useConvertAvailableQuantity } from './useConvertAvailableQuantity';
import {
  PantryOperation,
  useOperationUnits,
  type SelectedUnitInfo,
} from './useOperationUnits';
import { usePantryActionItem } from './usePantryActionItem';

interface PantryActionStateOptions {
  pantryItemId: string;
  /** The action is on this batch alone, so what it holds is what is available. */
  batch: UsedBatch | null;
  /** Selects which unit-eligibility query runs. */
  operation: PantryOperation;
  /** Asks what one package holds. */
  onEnterSize: () => void;
}

/**
 * What an action on a stack is measured in and held to: the stack, read live so
 * a write to it reaches the open action, and the unit its amount is in.
 */
export function usePantryActionState({
  pantryItemId,
  batch,
  operation,
  onEnterSize,
}: PantryActionStateOptions) {
  const units = useUnitIndex();
  const { pantryItem, stock, packages, purchases, state, retry } =
    usePantryActionItem(pantryItemId, batch);

  const [selectedUnitInfo, setSelectedUnitInfo] =
    useState<SelectedUnitInfo | null>(null);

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
      ? stockLeft(stock, insideAfter(stock, drawn, purchases, each))
      : inOwnUnit(-drawn);
  const leftAtShare = (share: number): ShownQuantity =>
    stock
      ? stockLeft(stock, insideAtShare(stock, share, purchases))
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
  const convertHere: ConvertHere = (amount, unitId) =>
    measure ? stackAmountIn(amount, unitId, measure, units) : null;
  // What is bought by weight is taken as weighed.
  const comesWeighed =
    operation === PantryOperation.Restock &&
    units.get(activeUnitId ?? '')?.type !== 'COUNT';
  const wholeOne =
    pantryItem && recorded && activeUnitId && !comesWeighed
      ? wholeOneIn(pantryItem.wholeOnlyUnitId, activeUnitId, recorded, units)
      : null;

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
      ? openOneOf(stock, packages)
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
    isOneSize: !stock || areOneSize(stock, purchases),
    leftAfter,
    leftAtShare,
    convertHere,
    packagesOfNetWeight,
    pantryItemId: pantryItem?.id,
    defaultUnit,
    defaultUnitIncrement: defaultIncrement,
    availableInSelectedUnit,
    availableLoading,
    conversionUnavailable,
    estimate,
    wholeOne,
    // A size is what one package holds, so only packages with none are asked.
    onEnterSize:
      estimate &&
      pantryItem?.netWeight === null &&
      pantryItem.unit.type === 'COUNT'
        ? onEnterSize
        : null,
    remainingNetWeight: effectiveNetWeight,
    netWeightUnit: pantryItem?.netWeightUnit ?? undefined,
    netWeightUnitId: pantryItem?.netWeightUnit?.id,
    isDualTracked,
    portionUnitId: pantryItem?.portionUnitId ?? null,
    openPackage,
    isPackaged: !!stock && isPackaged(stock),
  };

  return {
    /** Null until it is read. */
    pantryItem,
    shared,
    /** The units the amount can be stated in, as the picker lists them. */
    units: { groups, ranked: allUnits, loading: unitsLoading },
    state,
    retry,
  };
}
