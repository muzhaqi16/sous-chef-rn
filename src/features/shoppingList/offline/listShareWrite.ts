import { useApolloClient, useMutation } from '@apollo/client/react';
import { chainEntityWrite } from '#apollo/utils/entityWriteChain';
import { settleMutation } from '#apollo/utils/settleMutation';
import { SHOPPING_LIST_TABLE } from '#entities/shoppingList/listRows.generated';
import { ShareShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';

/**
 * Opens a list to its share code, or closes it again, online only, sent at the
 * newest version of the list the device holds; a list it does not hold fails
 * unsent. Resolves whether sharing now reads as the caller asked.
 */
export function useListShareWrite() {
  const client = useApolloClient();
  const [shareShoppingList] = useMutation(ShareShoppingListDocument);

  return async (
    listId: string,
    isPublic: boolean,
    failureMessage: string,
  ): Promise<boolean> => {
    const settled = await settleMutation(
      () =>
        chainEntityWrite(
          client.cache,
          { __typename: 'ShoppingList', id: listId },
          SHOPPING_LIST_TABLE,
          version =>
            shareShoppingList({
              variables: { input: { id: listId, version, isPublic } },
            }),
        ),
      { document: ShareShoppingListDocument, fallback: failureMessage },
    );
    return settled.status !== 'failed';
  };
}
