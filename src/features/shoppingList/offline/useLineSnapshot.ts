import { decodeRow } from '#replica/rowTables';
import { useApolloClient } from '@apollo/client/react';
import { SHOPPING_LIST_ITEM_TABLE } from '#entities/shoppingList/listRows.generated';
import { heldReplica } from '#replica/heldReplica';
import {
  UseToggleShoppingItem_ItemFragmentDoc,
  type UseToggleShoppingItem_ItemFragment,
} from '#features/shoppingList/hooks/mutations/useToggleShoppingItem.generated';

/** What a tick reads of its line before sending: the lock and the state. */
export interface LineSnapshot {
  version: number;
  isPurchased: boolean;
}

/**
 * Reads a line where the list is held: the row store while it is open, else
 * Apollo's cache, as the screen shows it either way.
 */
export function useLineSnapshot(): (itemId: string) => LineSnapshot | null {
  const client = useApolloClient();
  const rows = heldReplica();
  return itemId => {
    if (rows) {
      const [held] = rows.read(
        `SELECT * FROM ${SHOPPING_LIST_ITEM_TABLE.name} WHERE id = ?`,
        [itemId],
      );
      if (!held) return null;
      const line = decodeRow(SHOPPING_LIST_ITEM_TABLE, held);
      return { version: line.version, isPurchased: line.isPurchased };
    }
    const cacheId = client.cache.identify({
      __typename: 'ShoppingListItem',
      id: itemId,
    });
    if (!cacheId) return null;
    const snapshot =
      client.cache.readFragment<UseToggleShoppingItem_ItemFragment>({
        id: cacheId,
        fragment: UseToggleShoppingItem_ItemFragmentDoc,
        fragmentName: 'useToggleShoppingItem_item',
        optimistic: true,
      });
    return snapshot
      ? {
          version: snapshot.version,
          isPurchased: snapshot.purchaseInfo.isPurchased,
        }
      : null;
  };
}
