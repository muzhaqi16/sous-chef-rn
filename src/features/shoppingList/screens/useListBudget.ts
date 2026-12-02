import { skipToken, useFragment, useQuery } from '@apollo/client/react';
import { heldReplica } from '#replica/heldReplica';
import { useRowListWithCollaborators } from '#features/shoppingList/offline/useRowListReads';
import type {
  ShoppingListCollaboratorRow,
  ShoppingListRow,
} from '#entities/shoppingList/listRows.generated';
import { useTranslation } from '#i18n';
import { useUser } from '#store/useAppStore';
import { useDataState } from '#hooks/data/useDataState';
import { toastService } from '#services/toastService';
import { parseDecimalInput } from '#utils/parseDecimalInput';
import { useUpdateShoppingList } from '#features/shoppingList/hooks/mutations/useUpdateShoppingList';
import { useShoppingListBudget } from '#features/shoppingList/hooks/mutations/useShoppingListBudget';
import { listOwnershipOf } from '#features/shoppingList/utils/ownershipHelpers';
import { useShoppingListPermissions } from '#features/shoppingList/hooks/useShoppingListPermissions';
import { useListCostToGo } from '#features/shoppingList/hooks/useListCostToGo';
import { resolveCurrency, usePreferredCurrency } from '#domain/money';
import {
  ListBudgetDocument,
  UseListBudget_ListFragmentDoc,
  type UseListBudget_ListFragment,
} from './useListBudget.generated';

/** A list as Budget & prices reads it, out of the replica's rows. */
const budgetListOf = (
  list: ShoppingListRow,
  collaborators: readonly ShoppingListCollaboratorRow[],
): UseListBudget_ListFragment => ({
  __typename: 'ShoppingList',
  version: list.version,
  id: list.id,
  currency: list.currency,
  budgetAmount: list.budgetAmount,
  totalCost: list.totalCost,
  priceTracking: list.priceTracking,
  homeId: list.homeId,
  targetStore: list.targetStore && {
    __typename: 'Store',
    id: list.targetStore.id,
    name: list.targetStore.name,
  },
  home: list.home && {
    __typename: 'Home',
    version: list.home.version,
    id: list.home.id,
    myMembership: list.home.myMembership,
  },
  ownerships: list.ownerships.map(({ id, userId }) => ({
    __typename: 'ShoppingListOwnership',
    id,
    userId,
  })),
  collaboratorsConnection: {
    __typename: 'ShoppingListCollaboratorConnection',
    edges: collaborators.map(({ id }) => ({
      __typename: 'ShoppingListCollaboratorEdge',
      cursor: id,
      node: { __typename: 'ShoppingListCollaborator', id },
    })),
    pageInfo: { __typename: 'PageInfo', hasNextPage: false, endCursor: null },
    totalCount: collaborators.length,
  },
});

/** What finishing the budget field did: `invalid` is reported on the field. */
export type BudgetSaveOutcome = 'saved' | 'unchanged' | 'invalid';

/** A typed limit as the API takes it: empty clears it, a non-number is NaN. */
const budgetOf = (input: string): number | null =>
  input.trim() === '' ? null : parseDecimalInput(input);

/** A limit the list can take: empty, or a number from zero up. */
export const isBudgetInput = (input: string): boolean => {
  const amount = budgetOf(input);
  return amount === null || (!Number.isNaN(amount) && amount >= 0);
};

/**
 * A list's money for Budget & prices, read from the cache so it shows offline,
 * and the writes the screen's controls make, each saving itself local-first.
 */
export function useListBudget(listId: string) {
  const { t } = useTranslation();
  const user = useUser();
  const onRows = heldReplica() !== null;
  const query = useQuery(
    ListBudgetDocument,
    onRows
      ? skipToken
      : { variables: { id: listId }, fetchPolicy: 'cache-first' },
  );
  const read = useFragment({
    fragment: UseListBudget_ListFragmentDoc,
    fragmentName: 'useListBudget_list',
    from: onRows ? null : { __typename: 'ShoppingList', id: listId },
  });
  const rows = useRowListWithCollaborators(onRows ? listId : null);
  const list = onRows
    ? rows.list && budgetListOf(rows.list, rows.collaborators)
    : read.complete
    ? read.data
    : null;
  const loading = onRows ? rows.loading : query.loading;
  const error = onRows ? undefined : query.error;
  const refetch = onRows ? rows.refetch : query.refetch;

  const costToGo = useListCostToGo(listId);
  const preferred = usePreferredCurrency();

  const isOwner =
    listOwnershipOf(
      listId,
      list ? { ownerships: list.ownerships } : null,
      user?.id,
    ) === 'owner';
  const permissions = useShoppingListPermissions(list, user?.id);
  const state = useDataState({
    loading,
    error,
    hasResult: !!list,
    isEmpty: false,
  });

  const { updateShoppingList } = useUpdateShoppingList(
    t('errors.saveSettingsFailed'),
  );
  const { setPriceTracking } = useShoppingListBudget();
  const reportFailure = () => {
    toastService.error(t('errors.saveSettingsFailed'));
  };

  const saveBudget = (input: string): BudgetSaveOutcome => {
    if (!isBudgetInput(input)) return 'invalid';
    const amount = budgetOf(input);
    if (!list || amount === (list.budgetAmount?.amount ?? null)) {
      return 'unchanged';
    }
    // A list's amounts are in its currency, else the account's.
    const budgetAmount =
      amount === null
        ? null
        : { amount, currencyCode: resolveCurrency(list.currency, preferred) };
    const planning = list.currency
      ? { budgetAmount, currency: list.currency }
      : { budgetAmount };
    updateShoppingList(listId, { planning }).catch(reportFailure);
    return 'saved';
  };

  const pickStore = (store: { id: string; name: string } | null) => {
    if (store?.id === list?.targetStore?.id) return;
    updateShoppingList(listId, { targetStore: store }).catch(reportFailure);
  };

  return {
    list,
    /** Null until the unbought lines are read. */
    costToGo,
    /** The API's EDIT: the owner, a home's MEMBER and above, a collaborator holding canEdit. */
    canEdit: isOwner || permissions.canEditList,
    state,
    retry: () => {
      void refetch();
    },
    saveBudget,
    pickStore,
    setPriceTracking: (value: boolean) => {
      void setPriceTracking(listId, value);
    },
  };
}
