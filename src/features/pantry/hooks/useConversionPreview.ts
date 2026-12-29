import { skipToken, useQuery } from '@apollo/client/react';
import {
  QuantityConversionDocument,
  ConversionAvailabilityDocument,
} from '#operations/item/conversions.generated';
import { inTwoFigures } from '#entities/pantryItem/domain/estimatedUse';
import { useDebouncedValue } from '#hooks/utils/useDebouncedValue';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import type { ConvertHere } from '#features/pantry/types';
import { useTranslation } from '#i18n';
import { useUsesWithoutAccount } from '#store/useAppStore';
import {
  formatQuantityWithUnit,
  resolveQuantityNotation,
  type UnitLabelSource,
} from '#utils/formatQuantity';
import { useEstimateWords } from './useEstimateWords';

export interface UseConversionPreviewOptions {
  pantryItemId: string | undefined;
  /** Quantity the user typed (parsed as number) */
  inputQuantity: number | null;
  /** The unit the user selected */
  selectedUnitId: string | undefined;
  selectedUnit: UnitLabelSource;
  /** Null when the unit's notation is unknown; a fraction then wins. */
  selectedDisplayAsFraction?: boolean | null;
  /** The unit it converts to: the item's tracking unit, or its net weight's. */
  trackingUnitId: string | undefined;
  convertHere: ConvertHere;
}

interface ConversionPreviewResult {
  /**
   * "2 tbsp, about 30 g", where the server assumed a property it does not know,
   * such as water's density. An exact conversion needs no line of its own.
   */
  previewText: string | null;
  /** Whether the input preview conversion is loading */
  previewLoading: boolean;
  /** Raw input quantity converted to tracking/net-weight units (worked out here, else by the API) */
  convertedValue: number | null;
}

/** How long the amount holds still before the server is asked. */
export const DEBOUNCE_MS = 500;

export function useConversionPreview({
  pantryItemId,
  inputQuantity,
  selectedUnitId,
  selectedUnit,
  selectedDisplayAsFraction,
  trackingUnitId,
  convertHere,
}: UseConversionPreviewOptions): ConversionPreviewResult {
  const { t } = useTranslation('pantry');
  const aboutWords = useEstimateWords();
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
  const isEstimate =
    !!asked && !!availability?.isAvailable && availability.confidence < 1;

  let convertedValue = convertedLocally;
  let previewLoading = false;
  if (asked) {
    previewLoading = !settledRequest || converting;
    convertedValue = previewLoading
      ? null
      : convertData?.quantityConversion?.value ?? null;
  }

  const about =
    isEstimate && convertedValue !== null
      ? aboutWords({
          quantity: inTwoFigures(convertedValue),
          unitId: asked.toUnitId,
        })
      : null;
  const previewText =
    asked && about
      ? t('estimate.takes', {
          amount: formatQuantityWithUnit(asked.quantity, selectedUnit, {
            notation: resolveQuantityNotation(selectedDisplayAsFraction),
          }),
          about,
        })
      : null;

  return {
    previewText,
    previewLoading,
    convertedValue,
  };
}
