import { useShoppingList } from '#entities/shoppingList/shoppingListData';
import { resolveCurrency } from '#domain/money';
import { usePreferredCurrency } from '#hooks/settings/useMoney';

/**
 * The currency a price recorded on the list is in: the list's own, else the
 * account's, as the API records one. Null until the device holds the list:
 * the account's would name the wrong currency.
 */
export function useListCurrency(
  listId: string | null | undefined,
): string | null {
  const preferred = usePreferredCurrency();
  const list = useShoppingList(listId ?? null);
  if (!list) return null;
  return resolveCurrency(list.currencyCode, preferred);
}
