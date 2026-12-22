import { skipToken, useQuery } from '@apollo/client/react';
import type { UnitType } from '#domain/measure';
import { usePreservedListedLine } from '#entities/shoppingList/shoppingListData';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { MoveToPantryPurchaseInfoDocument } from '#features/shoppingList/components/moveToPantry/MoveToPantryModal.generated';
import { useUnitIndex } from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';

/** The unit a purchase was recorded in. */
interface PurchasedUnit {
  readonly id: string;
  readonly type: UnitType;
  readonly symbol: string;
}

interface UseMoveToPantryItemArgs {
  shoppingListItemId: string | null;
  skip: boolean;
}

/** The line being moved, and what was actually bought on it. */
export function useMoveToPantryItem({
  shoppingListItemId,
  skip,
}: UseMoveToPantryItemArgs) {
  // The line's row, which shows offline too. Kept once the move takes it off the
  // list: the sheet closes on the move's answer, and a refusal leaves it open.
  const line = usePreservedListedLine(shoppingListItemId ?? '');

  // The unit the purchase was recorded in, which only the server holds.
  const { data: purchaseData, error: purchaseError } = useQuery(
    MoveToPantryPurchaseInfoDocument,
    !skip && shoppingListItemId
      ? {
          variables: { id: shoppingListItemId },
          fetchPolicy: 'cache-first',
        }
      : skipToken,
  );
  useApolloErrorLogger(MoveToPantryPurchaseInfoDocument, purchaseError);
  const units = useUnitIndex();

  const purchaseInfo = line?.purchaseInfo ?? null;
  const purchase =
    purchaseData?.shoppingListItem?.purchasesConnection.edges[0]?.node;
  const heldPurchaseUnit = heldEntry(units, purchase?.quantity.unit);
  const purchasedUnit: PurchasedUnit | null =
    purchase && heldPurchaseUnit
      ? {
          id: heldPurchaseUnit.id,
          type: heldPurchaseUnit.type,
          symbol: purchase.unitLabel,
        }
      : null;

  return {
    shoppingListItem: line,
    purchasedQuantity: purchaseInfo?.isPurchased
      ? purchaseInfo.purchasedQuantity ?? null
      : null,
    // PER UNIT, as the API stores it, in the list's currency the move states;
    // the caller shows the total.
    purchasedUnitPrice: purchaseInfo?.isPurchased
      ? purchaseInfo.purchasedPrice?.amount ?? null
      : null,
    // What the purchase was recorded in. Only reached when the LINE carries no
    // unit of its own — the two agree otherwise, since the server derives one
    // from the other.
    purchasedUnit,
  };
}
