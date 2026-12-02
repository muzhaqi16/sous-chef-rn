import { skipToken, useQuery } from '@apollo/client/react';
import { heldReplica } from '#replica/heldReplica';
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
  const onRows = heldReplica() !== null;
  const { data, complete } = useLineFragment({
    fragment: MoveToPantryModal_ShoppingListItemFragmentDoc,
    fragmentName: 'MoveToPantryModal_shoppingListItem',
    id: shoppingListItemId ?? null,
  });
  // The replica holds what was bought on the line, which shows offline too.
  const line = useListLine(onRows ? shoppingListItemId ?? null : null);

  // A query, not the fragment above: that gates the whole sheet on `complete`,
  // and on a cold start the list query holds only `{ isPurchased movedToPantryAt }`,
  // so missing amounts would blank the sheet rather than just the prefill.
  const { data: purchaseData, error: purchaseError } = useQuery(
    MoveToPantryPurchaseInfoDocument,
    !skip && shoppingListItemId
      ? {
          variables: { id: shoppingListItemId },
          fetchPolicy: 'cache-first',
          // NOT `'all'`: a field error nulls the non-null `purchaseInfo` and so
          // `shoppingListItem`, which `'all'` WRITES onto the root field
          // ItemDetail reads, where it sticks and persists.
          errorPolicy: 'none',
        }
      : skipToken,
  );
  useApolloErrorLogger(MoveToPantryPurchaseInfoDocument, purchaseError);

  // The answer when there is one; the row's own offline.
  const purchaseInfo =
    purchaseData?.shoppingListItem?.purchaseInfo ??
    (onRows ? line?.purchaseInfo ?? null : null);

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
