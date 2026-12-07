import type { ListedLine } from './domain/listLine';
import type { ShoppingListItemRow } from './listRows.generated';

/** A line as the list's tabs and its cell show it. */
export const toListedLine = (line: ShoppingListItemRow): ListedLine => ({
  id: line.id,
  itemName: line.itemName,
  quantity: line.quantity,
  quantityInput: line.quantityInput,
  updatedAt: line.updatedAt,
  category: line.category,
  notes: line.notes,
  unitName: line.unitName,
  sortOrder: line.sortOrder,
  storeDepartment: line.storeDepartment,
  storeDepartmentOverride: line.storeDepartmentOverride,
  shoppingList: line.shoppingList,
  purchaseInfo: line.purchaseInfo,
  unit: line.unit,
  amount: line.amount,
  image: line.image,
  priceEstimate: line.priceEstimate,
  suggestedPrice: line.suggestedPrice,
  item: line.item,
});
