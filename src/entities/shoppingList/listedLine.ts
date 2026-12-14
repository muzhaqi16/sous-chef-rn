import type { UnitIndex } from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';
import type { LinePurchase, ListedLine } from './domain/listLine';
import { measureOf } from './lineQuantity';
import type { ShoppingListItemRow } from './listRows.generated';

/** Whether a line is bought, by whom, and what it cost. */
export const linePurchaseOf = ({
  isPurchased,
  movedToPantryAt,
  purchasedAt,
  purchasedBy,
  purchasedPrice,
  purchasedAmount,
}: ShoppingListItemRow['purchaseInfo']): LinePurchase => ({
  isPurchased,
  movedToPantryAt,
  purchasedAt,
  purchasedBy,
  purchasedPrice: purchasedPrice?.money ?? null,
  purchasedQuantity: purchasedAmount?.value ?? null,
});

/** A line as the list's tabs and its cell show it. */
export const toListedLine = (
  line: ShoppingListItemRow,
  units: UnitIndex,
): ListedLine => ({
  id: line.id,
  itemName: line.itemName,
  quantity: line.quantity?.value ?? null,
  quantityInput: line.quantityInput,
  updatedAt: line.updatedAt,
  categoryName: line.categoryName,
  notes: line.notes,
  unitLabel: line.unitLabel,
  positionKey: line.positionKey,
  storeDepartment: line.storeDepartment,
  storeDepartmentOverride: line.storeDepartmentOverride,
  shoppingList: line.shoppingList,
  purchaseInfo: linePurchaseOf(line.purchaseInfo),
  unit: heldEntry(units, line.quantity?.unit),
  amount: line.quantity && measureOf(line.quantity),
  image: line.image,
  priceEstimate: { estimated: line.priceEstimate.estimated?.money ?? null },
  suggestedPrice: line.suggestedPrice && {
    price: line.suggestedPrice.price.money,
    substitute: line.suggestedPrice.isSubstitute,
  },
  item: line.item,
});
