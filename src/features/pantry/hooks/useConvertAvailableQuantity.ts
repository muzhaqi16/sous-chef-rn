import { skipToken, useQuery } from '@apollo/client/react';
import { QuantityConversionDocument } from '#operations/item/conversions.generated';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import type { ConvertHere } from '#features/pantry/types';
import { useUsesWithoutAccount } from '#store/useAppStore';

interface UseConvertAvailableQuantityOptions {
  pantryItemId: string | undefined;
  /** The unit the user selected */
  selectedUnitId: string | undefined;
  /** The item's tracking unit */
  trackingUnitId: string | undefined;
  /** The item's current quantity in tracking units */
  availableInTrackingUnit: number;
  /** What the stock's own figures say it holds in the selected unit. */
  heldHere: number | null;
  convertHere: ConvertHere;
  /** For dual-tracked items: remaining quantity in the net weight unit */
  remainingNetWeight?: number | null;
  /** For dual-tracked items: the net weight unit ID */
  netWeightUnitId?: string;
}

/**
 * What is available in the selected unit, the only amount usable as a deduction
 * cap: worked out here where the device can, else asked of the server. With no
 * account there is none to ask, so the unit is one the stack can't be used in.
 */
export function useConvertAvailableQuantity({
  pantryItemId,
  selectedUnitId,
  trackingUnitId,
  availableInTrackingUnit,
  heldHere,
  convertHere,
  remainingNetWeight,
  netWeightUnitId,
}: UseConvertAvailableQuantityOptions) {
  const withoutAccount = useUsesWithoutAccount();
  const dual = remainingNetWeight != null && netWeightUnitId != null;
  const fromUnitId = dual ? netWeightUnitId : trackingUnitId;
  const fromQuantity = dual ? remainingNetWeight : availableInTrackingUnit;
  const local =
    selectedUnitId && fromUnitId
      ? selectedUnitId === fromUnitId
        ? fromQuantity
        : heldHere ??
          convertHere(
            { quantity: fromQuantity, unitId: fromUnitId },
            selectedUnitId,
          )
      : null;
  const unanswered =
    local === null && pantryItemId && selectedUnitId && fromUnitId
      ? {
          pantryItemId,
          quantity: { value: fromQuantity, unit: { id: fromUnitId } },
          toUnit: { id: selectedUnitId },
        }
      : null;
  const request = withoutAccount ? null : unanswered;
  const { data, loading, error } = useQuery(
    QuantityConversionDocument,
    request
      ? { variables: request, fetchPolicy: 'network-only', refetchOn: false }
      : skipToken,
  );
  useApolloErrorLogger(QuantityConversionDocument, error);
  const refused = !loading && !error && data?.quantityConversion === null;
  return {
    availableInSelectedUnit:
      local ?? (request ? data?.quantityConversion?.value ?? null : null),
    availableLoading: !!request && loading,
    conversionUnavailable: request ? refused : unanswered !== null,
  };
}
