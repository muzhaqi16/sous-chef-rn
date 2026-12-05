import { skipToken, useQuery } from '@apollo/client/react';
import { useLineFragment } from '#features/shoppingList/offline/useRowFragment';
import { useListLine } from '#features/shoppingList/offline/useListLine';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import {
  MoveToPantryModal_ShoppingListItemFragmentDoc,
  MoveToPantryPurchaseInfoDocument,
} from '#features/shoppingList/components/moveToPantry/MoveToPantryModal.generated';

interface UseMoveToPantryItemArgs {
  shoppingListItemId: string | null | undefined;
  skip: boolean;
}

/** The line being moved, and what was actually bought on it. */
export function useMoveToPantryItem({
  shoppingListItemId,
  skip,
}: UseMoveToPantryItemArgs) {
  const { data, complete } = useLineFragment({
    fragment: MoveToPantryModal_ShoppingListItemFragmentDoc,
    fragmentName: 'MoveToPantryModal_shoppingListItem',
    id: shoppingListItemId ?? null,
  });
  // What was bought on the line, which shows offline too.
  const line = useListLine(shoppingListItemId ?? null);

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

  const purchaseInfo = line?.purchaseInfo ?? null;

  return {
    shoppingListItem: shoppingListItemId && complete ? data : null,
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
    purchasedUnit:
      purchaseData?.shoppingListItem?.purchasesConnection.edges[0]?.node ??
      null,
  };
}
