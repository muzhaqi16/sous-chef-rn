import type { Money } from '#domain/money';
import { moneyOf } from '#entities/currency/moneyData';
import type { UnitIndex } from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';
import type { LinePurchase, ListedLine } from './domain/listLine';
import { measureOf } from './lineQuantity';
import type { ShoppingListItemRow } from './listRows.generated';

/** Whether a line is bought, by whom, where, and what it cost. */
export const linePurchaseOf = ({
  isPurchased,
  movedToPantryAt,
  purchasedAt,
  purchasedBy,
  store,
  unitPrice,
  purchasedQuantity,
}: ShoppingListItemRow['purchaseInfo']): LinePurchase => ({
  isPurchased,
  movedToPantryAt,
  purchasedAt,
  purchasedBy,
  store,
  purchasedPrice: unitPrice && moneyOf(unitPrice.money),
  purchasedQuantity: purchasedQuantity?.value ?? null,
});

/** A line's estimated price per one of its unit. */
export const estimatedPriceOf = ({
  unitPrice,
}: ShoppingListItemRow['priceEstimate']): Money | null =>
  unitPrice && moneyOf(unitPrice.money);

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
  amount: line.quantity && measureOf(line.quantity, units),
  image: line.image,
  priceEstimate: { estimated: estimatedPriceOf(line.priceEstimate) },
  suggestedPrice: line.suggestedPrice && {
    price: moneyOf(line.suggestedPrice.price.money),
    substitute: line.suggestedPrice.isSubstitute,
  },
  item: line.item,
});
