import { skipToken, useQuery } from '@apollo/client/react';
import {
  QuantityConversionDocument,
  ConversionAvailabilityDocument,
} from '#operations/item/conversions.generated';
import { useDebouncedValue } from '#hooks/utils/useDebouncedValue';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import type { ConvertHere } from '#features/pantry/types';
import { useUsesWithoutAccount } from '#store/useAppStore';
import {
  formatQuantityWithUnit,
  resolveQuantityNotation,
  type UnitLabelSource,
} from '#utils/formatQuantity';

export interface UseConversionPreviewOptions {
  pantryItemId: string | undefined;
  /** Quantity the user typed (parsed as number) */
  inputQuantity: number | null;
  /** The unit the user selected */
  selectedUnitId: string | undefined;
  selectedUnit: UnitLabelSource;
  /** Null when the unit's notation is unknown; a fraction then wins. */
  selectedDisplayAsFraction?: boolean | null;
  /** The item's tracking unit */
  trackingUnitId: string | undefined;
  trackingUnit: UnitLabelSource;
  trackingDisplayAsFraction?: boolean | null;
  convertHere: ConvertHere;
}

interface ConversionPreviewResult {
  /** e.g. "2 tbsp ≈ 29.57 mL" */
  previewText: string | null;
  /** Whether the input preview conversion is loading */
  previewLoading: boolean;
  /** Raw input quantity converted to tracking/net-weight units (worked out here, else by the API) */
  convertedValue: number | null;
  /**
   * How sure the server is of this conversion. Below 1 means it assumed a
   * property it does not know — water density, at 0.5 — so the preview says
   * approximate before the amount is recorded. Null when nothing was asked.
   */
  confidence: number | null;
}

/** How long the amount holds still before the server is asked. */
export const DEBOUNCE_MS = 500;

/** One side of "1 1/4 cup ≈ 295.74 mL", in its own unit's notation. */
const formatSide = (
  quantity: number,
  unit: UnitLabelSource,
  isDisplayedAsFraction: boolean | null | undefined,
): string =>
  formatQuantityWithUnit(quantity, unit, {
    notation: resolveQuantityNotation(isDisplayedAsFraction),
  });

export function useConversionPreview({
  pantryItemId,
  inputQuantity,
  selectedUnitId,
  selectedUnit,
  selectedDisplayAsFraction,
  trackingUnitId,
  trackingUnit,
  trackingDisplayAsFraction,
  convertHere,
}: UseConversionPreviewOptions): ConversionPreviewResult {
  const withoutAccount = useUsesWithoutAccount();
  const unitPair =
    selectedUnitId &&
    trackingUnitId &&
    selectedUnitId !== trackingUnitId &&
    inputQuantity != null &&
    inputQuantity > 0
      ? {
          pantryItemId,
          fromUnitId: selectedUnitId,
          toUnitId: trackingUnitId,
          quantity: inputQuantity,
        }
      : null;

  const convertedLocally = unitPair
    ? convertHere(
        { quantity: unitPair.quantity, unitId: unitPair.fromUnitId },
        unitPair.toUnitId,
      )
    : null;
  // Asked only where the device can't tell, and there is a server to ask.
  const asked = convertedLocally === null && !withoutAccount ? unitPair : null;

  // Certainty rides on the unit pair alone, so it is asked once per pair
  // rather than per keystroke. What the device converts is certain.
  const { data: certaintyData, error: certaintyError } = useQuery(
    ConversionAvailabilityDocument,
    asked
      ? {
          variables: {
            pantryItemId,
            fromUnit: { id: asked.fromUnitId },
            toUnit: { id: asked.toUnitId },
          },
          fetchPolicy: 'cache-first',
          refetchOn: false,
        }
      : skipToken,
  );

  // The server converts only once the input has held still; a key still
  // debouncing asks nothing.
  const requestKey = asked
    ? `${asked.quantity}|${asked.fromUnitId}|${asked.toUnitId}`
    : null;
  const settledKey = useDebouncedValue(requestKey, DEBOUNCE_MS);
  const settledRequest = requestKey === settledKey ? asked : null;

  const {
    data: convertData,
    loading: converting,
    error: convertError,
  } = useQuery(
    QuantityConversionDocument,
    settledRequest
      ? {
          variables: {
            pantryItemId: settledRequest.pantryItemId,
            quantity: {
              value: settledRequest.quantity,
              unit: { id: settledRequest.fromUnitId },
            },
            toUnit: { id: settledRequest.toUnitId },
          },
          fetchPolicy: 'network-only',
          refetchOn: false,
        }
      : skipToken,
  );

  useApolloErrorLogger(ConversionAvailabilityDocument, certaintyError);
  useApolloErrorLogger(QuantityConversionDocument, convertError);

  const availability = certaintyData?.conversionAvailability;
  const confidence =
    asked && availability?.isAvailable ? availability.confidence : null;

  let convertedValue = convertedLocally;
  let previewLoading = false;
  if (asked) {
    previewLoading = !settledRequest || converting;
    convertedValue = previewLoading
      ? null
      : convertData?.quantityConversion?.value ?? null;
  }

  const previewText =
    unitPair && convertedValue != null
      ? `${formatSide(
          unitPair.quantity,
          selectedUnit,
          selectedDisplayAsFraction,
        )} \u2248 ${formatSide(
          convertedValue,
          trackingUnit,
          trackingDisplayAsFraction,
        )}`
      : null;

  return {
    previewText,
    previewLoading,
    convertedValue,
    confidence,
  };
}
