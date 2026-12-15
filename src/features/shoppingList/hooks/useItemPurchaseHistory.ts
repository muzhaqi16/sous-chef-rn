import { useQuery } from '@apollo/client/react';
import type { ItemPurchase } from '#entities/shoppingList/domain/purchase';
import { GetItemPurchaseHistoryDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { usePagination } from '#hooks/utils/usePagination';
import { useDataState } from '#hooks/app/useDataState';
import { errorService } from '#services/errorService';
import { moneyOf } from '#entities/currency/moneyData';

const PAGE_SIZE = 30;

/**
 * An item's purchase ledger, fetched on demand: the detail screen carries only
 * the summary, and a frequently re-bought item runs past one page.
 */
export function useItemPurchaseHistory(itemId: string) {
  const { data, loading, error, refetch, observable } = useQuery(
    GetItemPurchaseHistoryDocument,
    {
      variables: { itemId, first: PAGE_SIZE },
      // NOT `'all'`: a field error in the non-null `purchasesConnection` nulls
      // `shoppingListItem`, which `'all'` WRITES onto the root field the
      // move-to-pantry sheet reads, where it sticks and persists. `'none'` loses
      // only a partial page.
      errorPolicy: 'none',
    },
  );

  const connection = data?.shoppingListItem?.purchasesConnection;
  const purchases: ItemPurchase[] =
    connection?.edges.map(
      ({ node: { quantity, unitPrice, totalPrice, ...purchase } }) => ({
        ...purchase,
        quantity: quantity.value,
        unitPrice: unitPrice && moneyOf(unitPrice.money),
        totalPrice: totalPrice && moneyOf(totalPrice),
      }),
    ) ?? [];

  const totalCount = connection?.totalCount ?? purchases.length;
  const {
    hasMore: hasNextPage,
    isLoadingMore: isFetchingMore,
    loadMore,
  } = usePagination({
    pageInfo: connection?.pageInfo,
    loading,
    itemCount: purchases.length,
    observable,
    cursorVariableName: 'after',
    restart: refetch,
  });

  // A failed read is not an empty history: rendering both as the empty state
  // advises buying something the user may already own, exactly when the app
  // cannot know. `useDataState` also splits offline out of error.
  const state = useDataState({
    loading,
    error,
    hasResult: data !== undefined,
    isEmpty: purchases.length === 0,
  });

  const retry = () => {
    // Under `errorPolicy: 'none'` a failed refetch REJECTS rather than
    // resolving with the error, so this catch runs on an ordinary failure too.
    void refetch().catch(refetchError =>
      errorService.reportError(refetchError, {
        operation: 'PurchaseHistory.retry',
      }),
    );
  };

  return {
    purchases,
    totalCount,
    state,
    loadMore,
    hasNextPage,
    isFetchingMore,
    retry,
  };
}
