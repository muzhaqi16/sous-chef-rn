import { useMutation } from '@apollo/client/react';
import { UnreadVersionError } from '#apollo/utils/entityWriteChain';
import { settleMutation } from '#apollo/utils/settleMutation';
import { SHOPPING_LIST_TABLE } from '#entities/shoppingList/listRows.generated';
import { ShareShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { heldRow } from '#replica/useRow';

/**
 * Opens a list to its share code, or closes it again, online only, sent at the
 * version of the list the device holds as it sends; a list it does not hold
 * fails unsent. Resolves whether sharing now reads as the caller asked.
 */
export function useListShareWrite() {
  const [shareShoppingList] = useMutation(ShareShoppingListDocument);

  return async (
    listId: string,
    isPublic: boolean,
    failureMessage: string,
  ): Promise<boolean> => {
    const settled = await settleMutation(
      () => {
        const version = heldRow(SHOPPING_LIST_TABLE, listId)?.version;
        return version === undefined
          ? Promise.reject(new UnreadVersionError('ShoppingList'))
          : shareShoppingList({
              variables: { input: { id: listId, version, isPublic } },
            });
      },
      { document: ShareShoppingListDocument, fallback: failureMessage },
    );
    return settled.status !== 'failed';
  };
}
