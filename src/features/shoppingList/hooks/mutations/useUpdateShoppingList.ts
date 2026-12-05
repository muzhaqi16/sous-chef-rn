/**
 * Local-first: the changed fields are cached PERMANENTLY before firing, and a
 * replay re-sends absolute sets keyed by the list id. A rejection restores the
 * pre-edit snapshot and throws, leaving the one message to the caller's toast.
 */

import { useApolloClient } from '@apollo/client/react';
import { ListSavingsDocument } from '#features/shoppingList/hooks/useListSavings.generated';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { feedEngine } from '#apollo/feed/feedEngine';
import { GraphQLNetworkError } from '#utils/errors/graphqlErrors';
import { appliedPayload } from '#utils/errors/mutationPayload';
import {
  SyncScopeKind,
  type ListStatus,
  type ShoppingListPlanningInput,
} from '#graphql/generated/schemaTypes';
import { updateShoppingListWrite } from '#features/shoppingList/offline/localWrites';
import { readListRow } from '#features/shoppingList/offline/readListRow';
import type { ShoppingListRow } from '#entities/shoppingList/listRows.generated';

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
    const localStore: ShoppingListRow['targetStore'] | undefined =
      targetStore === undefined
        ? undefined
        : // The chain is the answer's to state.
          targetStore && { __typename: 'Store', ...targetStore, chain: null };
    const snapshot = readListRow(id);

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
    // it; the feed reports only the list, so the lines are read again in full.
    if (updated && targetStore !== undefined) {
      feedEngine.refresh(SyncScopeKind.ShoppingList, id);
      void client.refetchQueries({ include: [ListSavingsDocument] });
    }
    return updated;
  };

  return { updateShoppingList };
}
