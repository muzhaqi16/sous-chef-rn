import { useShoppingList } from '#entities/shoppingList/shoppingListData';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';

/**
 * Whether the list asks what a recorded line cost, whatever the Budget & prices
 * switch. A list not read yet asks, as tracking is on by default.
 */
export function useListTracksPrices(
  listId: string | null | undefined,
): boolean {
  const list = useShoppingList(listId ?? null);
  return list ? list.tracksPrices : true;
}

/**
 * Whether recording a line of this list asks what it cost: prices are on and
 * the list tracks them.
 */
export function useListAsksPrice(listId: string | null | undefined): boolean {
  const pricesOn = useBudgetAndPricesEnabled();
  const tracks = useListTracksPrices(listId);
  return pricesOn && tracks;
}
