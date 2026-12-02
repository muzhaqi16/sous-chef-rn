/**
 * Local-first: the changed fields are cached PERMANENTLY before firing, and a
 * replay re-sends absolute sets keyed by the list id. A rejection restores the
 * pre-edit snapshot and throws, leaving the one message to the caller's toast.
 */

import { useApolloClient } from '@apollo/client/react';
import { GetShoppingListItemsFilteredDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { ListSavingsDocument } from '#features/shoppingList/hooks/useListSavings.generated';
import {
  UseUpdateShoppingList_ListFragmentDoc,
  type UseUpdateShoppingList_ListFragment,
} from './useUpdateShoppingList.generated';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { GraphQLNetworkError } from '#utils/errors/graphqlErrors';
import { appliedPayload } from '#utils/errors/mutationPayload';
import type {
  ListStatus,
  ShoppingListPlanningInput,
} from '#graphql/generated/schemaTypes';
import { updateShoppingListWrite } from '#features/shoppingList/offline/localWrites';
import { readListRow } from '#features/shoppingList/offline/readListRow';

interface ShoppingListSettingsUpdate {
  name?: string;
  isDefault?: boolean;
  // Absolute status set — drives archive via updateShoppingList(status: ARCHIVED).
  status?: ListStatus;
  // Rides on the same write as the rename: every versioned write bumps the
  // version, so a second write would need the first one's answer first.
  planning?: Pick<ShoppingListPlanningInput, 'budgetAmount' | 'currency'>;
  // The trip's store, where a ticked line's price is recorded; null clears it.
  // Sent as planning.targetStoreId; the name is for the local write.
  targetStore?: { id: string; name: string } | null;
}

export function useUpdateShoppingList(fallbackErrorMessage: string) {
  const client = useApolloClient();
  const update = useLocalWrite(updateShoppingListWrite, {
    fallback: fallbackErrorMessage,
    present: 'none',
  });

  const updateShoppingList = async (
    id: string,
    updates: ShoppingListSettingsUpdate,
  ) => {
    const { targetStore, ...fields } = updates;
    const planning =
      targetStore === undefined
        ? fields.planning
        : { ...fields.planning, targetStoreId: targetStore?.id ?? null };
    const localStore:
      | UseUpdateShoppingList_ListFragment['targetStore']
      | undefined =
      targetStore === undefined
        ? undefined
        : targetStore && { __typename: 'Store', ...targetStore };
    const snapshot =
      readListRow(id) ??
      client.cache.readFragment<UseUpdateShoppingList_ListFragment>({
        id: client.cache.identify({ __typename: 'ShoppingList', id }),
        fragment: UseUpdateShoppingList_ListFragmentDoc,
        fragmentName: 'useUpdateShoppingList_list',
        optimistic: true,
      });

    // The server requires the version: an update sent without one reports success
    // while overwriting a concurrent edit. The snapshot's is the one to send.
    if (!snapshot) {
      throw new GraphQLNetworkError(fallbackErrorMessage);
    }

    const settled = await update.send(
      {
        input: {
          id,
          ...fields,
          ...(planning !== undefined && { planning }),
          version: snapshot.version,
        },
      },
      {
        entity: { __typename: 'ShoppingList', id },
        fields: {
          ...(updates.name !== undefined && { name: updates.name }),
          ...(updates.isDefault !== undefined && {
            isDefault: updates.isDefault,
          }),
          ...(updates.status !== undefined && { status: updates.status }),
          ...(updates.planning?.budgetAmount !== undefined && {
            budgetAmount: updates.planning.budgetAmount && {
              __typename: 'CurrencyAmount',
              ...updates.planning.budgetAmount,
            },
          }),
          ...(updates.planning?.currency !== undefined && {
            currency: updates.planning.currency,
          }),
          ...(localStore !== undefined && { targetStore: localStore }),
          updatedAt: new Date().toISOString(),
        },
      },
    );
    if (settled.failure) throw new GraphQLNetworkError(settled.failure.body);

    // Queued (offline / API down): the permanent write stands and the update
    // replays keyed by the list id; there is no server entity to return.
    const updated = appliedPayload(settled.data)?.shoppingList ?? null;
    // The list's store prices every line's suggestion and the savings against
    // it, which the list the response carries does not restate.
    if (updated && targetStore !== undefined) {
      void client.refetchQueries({
        include: [GetShoppingListItemsFilteredDocument, ListSavingsDocument],
      });
    }
    return updated;
  };

  return { updateShoppingList };
}
