/** Adds to a list whose rows are only on this phone: a food it holds stays one line. */
import { eq } from 'drizzle-orm';
import { sameFood } from '#domain/sameFood';
import { moneyOf } from '#entities/currency/moneyData';
import { decimalOf, RATE_SCALE } from '#entities/currency/moneyInput';
import type { LocalShoppingListItem } from '#entities/shoppingList/items';
import {
  lineUnitIdOf,
  localLineQuantity,
} from '#entities/shoppingList/lineQuantity';
import {
  SHOPPING_LIST_ITEM_DEFAULTS,
  SHOPPING_LIST_ITEM_TABLE,
  shoppingListItemRows,
  type ShoppingListItemFields,
  type ShoppingListItemRow,
} from '#entities/shoppingList/listRows.generated';
import { pieceUnitIn } from '#entities/unit/domain/pieceUnit';
import { figureIn, type UnitIndex, unitsReadIn } from '#entities/unit/unitData';
import {
  lineAfterAdding,
  type LineFigures,
} from '#features/shoppingList/domain/lineAfterAdding';
import type { RowEdit } from '#replica/rowWrites';
import { formatQuantityAsFraction } from '#utils/formatQuantity';

type AddAsSent = LocalShoppingListItem['sent'];

const foodOf = ({
  item,
  itemName,
}: Pick<ShoppingListItemFields, 'item' | 'itemName'>) => ({
  itemId: item?.id ?? null,
  name: itemName ?? '',
});

const estimateOf = ({
  priceEstimate: { unitPrice },
}: Pick<ShoppingListItemFields, 'priceEstimate'>) =>
  unitPrice && moneyOf(unitPrice.money);

const priceEstimateOf = ({
  estimate,
  amount,
}: LineFigures): ShoppingListItemFields['priceEstimate'] => ({
  __typename: 'PriceEstimate',
  unitPrice: estimate && {
    __typename: 'UnitPrice',
    money: {
      __typename: 'CurrencyAmount',
      amount: decimalOf(estimate.amount, RATE_SCALE),
      currencyCode: estimate.currencyCode,
    },
    per: figureIn(1, amount?.unitId ?? ''),
  },
});

/** The size of the line's packages, which one add's may not be another's. */
function packageSizeAfter(
  held: ShoppingListItemRow,
  { packageSize }: ShoppingListItemFields,
): ShoppingListItemFields['packageSize'] {
  // The purchase the size described ended with it.
  if (held.isPurchased) return packageSize;
  const isSame =
    packageSize?.value === held.packageSize?.value &&
    packageSize?.unit.id === held.packageSize?.unit.id;
  return !packageSize || isSame ? held.packageSize : null;
}

/** What a moved line brings to one still to buy, which keeps its own details. */
const joining = (
  held: ShoppingListItemRow,
  moved: ShoppingListItemFields,
): ShoppingListItemFields => ({
  ...moved,
  brand: null,
  categoryName: null,
  storeInfo: SHOPPING_LIST_ITEM_DEFAULTS.fields.storeInfo,
  notes: held.notes ? null : moved.notes,
});

/** `held` once `added` lands on it, on top of the list where it states no place. */
function landedOn(
  held: ShoppingListItemRow,
  added: ShoppingListItemFields,
  sent: AddAsSent,
  units: UnitIndex,
): Partial<ShoppingListItemFields> {
  const { isPurchased } = held;
  const takesAmount = isPurchased || !held.quantity;
  const after = lineAfterAdding(
    {
      amount: held.quantity && {
        quantity: held.quantity.value,
        unitId: lineUnitIdOf(held),
      },
      estimate: estimateOf(held),
      notes: held.notes,
      isBought: isPurchased,
    },
    {
      amount: {
        quantity: added.quantity?.value ?? 1,
        // One sent with no unit's id is in pieces; one not sent names none.
        unitId:
          lineUnitIdOf(added) ??
          (sent?.quantity && pieceUnitIn(units.values())?.id) ??
          null,
      },
      estimate:
        sent?.pricing?.unitPrice === undefined ? undefined : estimateOf(added),
      notes: added.notes,
    },
    units,
    formatQuantityAsFraction,
  );
  const quantity =
    after.amount &&
    localLineQuantity(
      held.quantity,
      after.amount.quantity,
      after.amount.unitId ?? '',
    );
  return {
    quantity,
    // A total was not typed.
    quantityInput: takesAmount
      ? added.quantityInput
      : quantity === held.quantity
      ? held.quantityInput
      : null,
    ...(takesAmount && { unitLabel: added.unitLabel }),
    priceEstimate: priceEstimateOf(after),
    notes: after.notes,
    packageSize: packageSizeAfter(held, added),
    positionKey: added.positionKey,
    ...(added.brand && { brand: added.brand }),
    ...(added.categoryName && { categoryName: added.categoryName }),
    ...(added.storeInfo.preferredStore && { storeInfo: added.storeInfo }),
    ...(sent?.priority && { priority: added.priority }),
    ...(sent?.recipeContext && { sourceInfo: added.sourceInfo }),
    ...(isPurchased && {
      itemName: added.itemName,
      purchaseInfo: SHOPPING_LIST_ITEM_DEFAULTS.fields.purchaseInfo,
    }),
    updatedAt: added.updatedAt,
  };
}

/** How many lines landing an add made, and how many it put back to buy. */
interface Landed {
  readonly made: number;
  readonly reopened: number;
}

/**
 * Lands `lines` on their list, each on the line it holds of the same food, one
 * still to buy before one bought, else as a line of its own. They land in
 * turn, so two of one food make one line. `isMove` says they come off another
 * list, and were not asked for on this one.
 */
export function landLines(
  edit: RowEdit,
  listId: string,
  lines: readonly ShoppingListItemFields[],
  rows: readonly LocalShoppingListItem[],
  isMove: boolean,
): Landed {
  const units = unitsReadIn(edit);
  const sentBy = new Map(rows.map(({ id, sent }) => [id, sent]));
  const listed = new Map(
    edit
      .select(shoppingListItemRows, eq(shoppingListItemRows.listId, listId))
      .map(line => [line.id, line]),
  );
  let made = 0;
  let reopened = 0;
  for (const added of lines) {
    const food = foodOf(added);
    const same = [...listed.values()].filter(line =>
      sameFood(foodOf(line), food),
    );
    const held = same.find(line => !line.isPurchased) ?? same[0];
    if (held) {
      edit.patch(
        SHOPPING_LIST_ITEM_TABLE,
        held.id,
        landedOn(
          held,
          isMove && !held.isPurchased ? joining(held, added) : added,
          sentBy.get(added.id),
          units,
        ),
      );
      if (held.isPurchased) reopened += 1;
    } else {
      edit.put(SHOPPING_LIST_ITEM_TABLE, added);
      made += 1;
    }
    const landed = edit.read(SHOPPING_LIST_ITEM_TABLE, held?.id ?? added.id);
    if (landed) listed.set(landed.id, landed);
  }
  return { made, reopened };
}
