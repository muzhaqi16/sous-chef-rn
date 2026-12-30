import { usePreservedListedLine } from '#entities/shoppingList/shoppingListData';

/** The line being moved, and what was bought on it, in the line's unit. */
export function useMoveToPantryItem(shoppingListItemId: string | null) {
  // The line's row, which shows offline too. Kept once the move takes it off the
  // list: the sheet closes on the move's answer, and a refusal leaves it open.
  const line = usePreservedListedLine(shoppingListItemId ?? '');
  const bought = line?.purchaseInfo.isPurchased ? line.purchaseInfo : null;

  return {
    shoppingListItem: line,
    purchasedQuantity: bought?.purchasedQuantity ?? null,
    // PER UNIT, as the API stores it, in the list's currency the move states;
    // the caller shows the total.
    purchasedUnitPrice: bought?.purchasedPrice?.amount ?? null,
  };
}
