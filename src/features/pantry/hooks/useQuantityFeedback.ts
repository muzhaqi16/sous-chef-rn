import {
  useConversionPreview,
  type UseConversionPreviewOptions,
} from './useConversionPreview';
import { useEstimateWords } from './useEstimateWords';
import {
  estimatedDrawOf,
  inSelectedUnit,
  shownParts,
  snapDeductionToCap,
} from '#features/pantry/utils/judgeDeduction';
import { useTranslation } from '#i18n';
import { inCountedUnit } from '#entities/pantryItem/domain/stockDisplay';
import type {
  PantryActionSharedState,
  ShownQuantity,
} from '#features/pantry/types';

interface QuantityFeedbackResult {
  /** Conversion preview (text, loading state, server certainty) */
  conversion: {
    previewText: string | null;
    previewLoading: boolean;
    confidence: number | null;
  };
  /** What is left after the input, as it will read (null if no valid input) */
  remaining: ShownQuantity | null;
  /** What is available, for the "exceeds" message */
  available: ShownQuantity | null;
}

/** A pantry action's preview: a dual-tracked item previews into its net weight. */
export function actionConversionOptions(
  inputQuantity: number | null,
  shared: PantryActionSharedState,
): UseConversionPreviewOptions {
  const toNetWeight = shared.isDualTracked && shared.isConvertedUnit;
  const trackingUnitId = toNetWeight
    ? shared.netWeightUnitId
    : shared.trackingUnitId;
  return {
    pantryItemId: shared.pantryItemId,
    inputQuantity,
    selectedUnitId: shared.activeUnitId,
    selectedUnit: shared.activeUnit,
    selectedDisplayAsFraction: shared.displayAsFractionOf(shared.activeUnitId),
    trackingUnitId,
    trackingUnit:
      toNetWeight && shared.netWeightUnit !== undefined
        ? shared.netWeightUnit
        : shared.trackingUnit,
    trackingDisplayAsFraction: shared.displayAsFractionOf(trackingUnitId),
    convertHere: shared.convertHere,
  };
}

/**
 * Shared quantity feedback for consume / waste modals. A dual-tracked item's
 * input converts to its net weight; what is left reads as the row will.
 */
export function useQuantityFeedback(
  inputQuantity: number | null,
  shared: PantryActionSharedState,
): QuantityFeedbackResult {
  const { t } = useTranslation('pantry');
  const aboutWords = useEstimateWords();
  // For dual-tracked items, convert input to net weight unit (e.g. cups → grams)
  const conversion = useConversionPreview(
    actionConversionOptions(shared.estimate ? null : inputQuantity, shared),
  );

  const hasInput = inputQuantity !== null && !isNaN(inputQuantity);
  const inActiveUnit = (quantity: number) => inSelectedUnit(quantity, shared);
  if (shared.estimate) {
    const cap = shared.availableInSelectedUnit;
    const typed = hasInput ? inputQuantity : 0;
    const taken = cap === null ? typed : snapDeductionToCap(typed, cap);
    const over = cap !== null && taken > cap;
    const drawn = taken > 0 && !over ? estimatedDrawOf(taken, shared) : null;
    const about = drawn && aboutWords(drawn);
    const stated = shownParts({ ...inActiveUnit(taken), isEstimated: false });
    const amount = `${stated.amount} ${stated.unit}`;
    const packages =
      drawn && shared.trackingUnitId
        ? shared.convertHere(drawn, shared.trackingUnitId)
        : null;
    return {
      conversion: {
        previewText:
          drawn &&
          (about
            ? t('estimate.takes', { amount, about })
            : t('estimate.takesLittle', { amount })),
        previewLoading: false,
        confidence: null,
      },
      remaining: over
        ? inActiveUnit(cap - taken)
        : packages === null
        ? null
        : shared.leftAfter(packages),
      available: cap === null ? null : inActiveUnit(cap),
    };
  }
  let remaining: ShownQuantity | null = null;
  let available: ShownQuantity | null = null;
  // A dual-tracked stack typed in its own net-weight unit draws just that much
  // of what it holds; another unit waits for the API to convert it into that.
  const inNetWeightUnit =
    shared.isDualTracked &&
    shared.activeUnitId !== shared.trackingUnitId &&
    shared.activeUnitId === shared.netWeightUnitId;
  const netWeightDrawn = inNetWeightUnit
    ? hasInput
      ? inputQuantity
      : null
    : shared.isConvertedUnit
    ? conversion.convertedValue
    : null;

  // What is left always reads as the row will ("9 cans", "1 lb", "2 doz"),
  // whatever unit the amount was typed in.
  if (shared.exactFactor !== null) {
    // The tracking unit or a dozen of it: no conversion.
    const factor = shared.exactFactor;
    const cap = shared.trackingQuantity;
    available = shared.leftAfter(0);
    remaining = hasInput
      ? shared.leftAfter(
          inCountedUnit(
            snapDeductionToCap(inputQuantity, cap / factor),
            factor,
          ),
        )
      : null;
  } else if (
    shared.isDualTracked &&
    (inNetWeightUnit || netWeightDrawn !== null) &&
    shared.remainingNetWeight != null &&
    shared.netWeightUnit !== undefined
  ) {
    // An amount in net weight, which the stack's own package size turns into
    // packages. Dual tracking implies both the remaining weight and its unit
    // are present.
    const unit = shared.netWeightUnit;
    const inNetWeight = (quantity: number): ShownQuantity => ({
      quantity,
      unit,
      isDisplayedAsFraction: shared.displayAsFractionOf(shared.netWeightUnitId),
    });
    available = inNetWeight(shared.remainingNetWeight);
    if (netWeightDrawn !== null) {
      const drawn = shared.packagesOfNetWeight(netWeightDrawn);
      remaining =
        drawn === null
          ? inNetWeight(shared.remainingNetWeight - netWeightDrawn)
          : shared.leftAfter(drawn);
    }
  } else if (!shared.isConvertedUnit) {
    // Tracking unit selected — prefer the converter's cap when available
    // (handles dual-tracked items where tracking unit matches net-weight unit).
    const availableInUnit =
      shared.availableInSelectedUnit ??
      (shared.activeUnitId === shared.trackingUnitId
        ? shared.trackingQuantity
        : null);
    if (availableInUnit !== null) {
      available = inActiveUnit(availableInUnit);
      remaining = hasInput
        ? shared.leftAfter(snapDeductionToCap(inputQuantity, availableInUnit))
        : null;
    }
  } else if (shared.availableInSelectedUnit != null) {
    // A converted unit on a stack with no net weight: what is available was
    // converted from the tracking quantity, so the same share of it goes.
    const inSelected = shared.availableInSelectedUnit;
    available = inActiveUnit(inSelected);
    if (hasInput) {
      const taken = snapDeductionToCap(inputQuantity, inSelected);
      remaining =
        inSelected > 0
          ? shared.leftAfter((taken / inSelected) * shared.trackingQuantity)
          : inActiveUnit(inSelected - taken);
    }
  }

  return { conversion, remaining, available };
}
