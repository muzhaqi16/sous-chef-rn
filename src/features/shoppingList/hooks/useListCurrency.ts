import { useListFragment } from '#features/shoppingList/offline/useRowFragment';
import { resolveCurrency, usePreferredCurrency } from '#domain/money';
import { UseListCurrency_ListFragmentDoc } from './useListCurrency.generated';

/**
 * The currency a price recorded on the list is in: the list's own, else the
 * account's, as the API records one. Null until the device holds the list:
 * the account's would name the wrong currency.
 */
export function useListCurrency(
  listId: string | null | undefined,
): string | null {
  const preferred = usePreferredCurrency();
  const read = useListFragment({
    fragment: UseListCurrency_ListFragmentDoc,
    fragmentName: 'useListCurrency_list',
    id: listId ?? null,
  });
  if (!read.complete) return null;
  return resolveCurrency(read.data.currency, preferred);
}
