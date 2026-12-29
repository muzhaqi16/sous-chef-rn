import {
  useConversionPreview,
  type UseConversionPreviewOptions,
} from './useConversionPreview';
import { useEstimateWords } from './useEstimateWords';
import type { Amount } from '#domain/measure';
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

/** What is left once an estimated draw goes; null where nothing here converts it. */
function leftOnceEstimated(
  drawn: Amount,
  shared: PantryActionSharedState,
): ShownQuantity | null {
  const { remainingNetWeight, trackingUnitId } = shared;
  if (drawn.unitId === shared.netWeightUnitId && remainingNetWeight) {
    return shared.leftAtShare(1 - drawn.quantity / remainingNetWeight);
  }
  const packages = trackingUnitId
    ? shared.convertHere(drawn, trackingUnitId)
    : null;
  return packages === null ? null : shared.leftAfter(packages);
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
  const converted = useConversionPreview(
    actionConversionOptions(shared.estimate ? null : inputQuantity, shared),
  );
  const conversion = {
    ...converted,
    previewText: shared.isSizeKnown ? converted.previewText : null,
  };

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
        : drawn && leftOnceEstimated(drawn, shared),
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
    shared.ownFactor === null &&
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
      const left = shared.remainingNetWeight - netWeightDrawn;
      remaining =
        shared.packagesOfNetWeight(netWeightDrawn) === null ||
        shared.remainingNetWeight <= 0
          ? inNetWeight(left)
          : shared.leftAtShare(left / shared.remainingNetWeight);
    }
  } else if (!shared.isConvertedUnit || shared.ownFactor !== null) {
    // Tracking unit selected, or a dozen of it — prefer the converter's cap when
    // available (dual-tracked items whose tracking unit is the net-weight unit).
    const availableInUnit =
      shared.availableInSelectedUnit ??
      (shared.activeUnitId === shared.trackingUnitId
        ? shared.trackingQuantity
        : null);
    if (availableInUnit !== null) {
      available = inActiveUnit(availableInUnit);
      remaining = hasInput
        ? shared.leftAfter(
            inCountedUnit(
              snapDeductionToCap(inputQuantity, availableInUnit),
              shared.ownFactor ?? 1,
            ),
          )
        : null;
    }
  } else if (shared.availableInSelectedUnit != null) {
    // A converted unit on a stack with no net weight: the share it takes of
    // what is available in that unit is the share of the stock that goes.
    const inSelected = shared.availableInSelectedUnit;
    available = inActiveUnit(inSelected);
    if (hasInput) {
      const taken = snapDeductionToCap(inputQuantity, inSelected);
      remaining =
        inSelected > 0
          ? shared.leftAtShare(1 - taken / inSelected)
          : inActiveUnit(inSelected - taken);
    }
  }

  return { conversion, remaining, available };
}
