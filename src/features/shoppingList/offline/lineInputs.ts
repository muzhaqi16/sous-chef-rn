/** A line's add and edit in the app's values, as the API takes them: every amount names its unit. */
import { flexibleQuantityValue } from '#domain/stockAmount';
import type {
  LineEdit,
  LineItemRef,
  LineRequest,
  UnitRef,
} from '#entities/shoppingList/domain/lineAdd';
import {
  measurementProfileInputOf,
  stockAmountInputOf,
} from '#entities/pantryItem/stockAmountInput';
import { priorityOfRank } from '#entities/shoppingList/linePriority';
import { lineUnitIdOf } from '#entities/shoppingList/lineQuantity';
import type { ShoppingListItemRow } from '#entities/shoppingList/listRows.generated';
import type { Money } from '#domain/money';
import {
  currencyAmountInputOf,
  unitPriceInputOf,
} from '#entities/currency/moneyInput';
import { PIECE_REF } from '#entities/unit/domain/unit';
import { unitRefInputOf } from '#entities/unit/unitRefInput';
import type { MoveToPantryInput } from '#features/shoppingList/domain/moveToPantry';
import type {
  BatchAddShoppingListItemInput,
  ItemRefInput,
  PricingEstimatesInput,
  QuantityInput,
  StockAmountInput,
  UnitRefInput,
  UpdateShoppingListItemInput,
} from '#graphql/generated/schemaTypes';

/** A line's add as sent, less the id it mints. */
export type AddedLineInput = Omit<BatchAddShoppingListItemInput, 'id'>;

/** A line's update as sent, less its id and version. */
export type LineUpdateInput = Omit<
  UpdateShoppingListItemInput,
  'id' | 'version'
>;

const itemRefInputOf = (item: LineItemRef): ItemRefInput => {
  if (item.itemId !== undefined) return { itemId: item.itemId };
  if (item.inline !== undefined) return { inline: item.inline };
  return { variationId: item.variation };
};

/** The unit the line is in; else a piece, as an add sends a word no unit has (`lineUnitFields`). */
export const lineUnitOf = (line: ShoppingListItemRow): UnitRefInput =>
  unitRefInputOf({ id: lineUnitIdOf(line) ?? '' }) ?? PIECE_REF;

/** An estimate as sent, per one of `unit`: null clears the line's pricing. */
function pricingInputOf(
  pricing: NonNullable<LineRequest['pricing']> | null,
  unit: UnitRefInput,
): PricingEstimatesInput | null {
  if (pricing === null) return null;
  const { estimatedPrice } = pricing;
  if (estimatedPrice === undefined) return {};
  return {
    unitPrice: estimatedPrice && unitPriceInputOf(estimatedPrice, unit),
  };
}

/**
 * An add's amount. A line naming no unit sends one in pieces, except an
 * unpriced one of no amount or an amount of one: the API's add default, one in
 * the unit the item is counted in (its preferred tracking unit, else a unit it
 * is sold in), else one piece, is that amount. A priced line names its unit,
 * because its price is per one of it.
 */
function addedQuantity({
  quantity,
  unit,
  pricing,
}: LineRequest): QuantityInput | undefined {
  if (unit) return { value: quantity ?? 1, unit };
  const priced = pricing?.estimatedPrice != null;
  if (!priced && (quantity == null || flexibleQuantityValue(quantity) === 1)) {
    return undefined;
  }
  return { value: quantity ?? 1, unit: PIECE_REF };
}

/** One package's size: a size with no unit names nothing the API can use. */
function addedPackageSize({
  netWeight,
}: LineRequest): QuantityInput | undefined {
  if (netWeight?.netWeight == null || !netWeight.netWeightUnitId) {
    return undefined;
  }
  return {
    value: netWeight.netWeight,
    unit: { id: netWeight.netWeightUnitId },
  };
}

/** The add of `line`, each field it leaves out left out. */
export function addedLineInput(line: LineRequest): AddedLineInput {
  const quantity = addedQuantity(line);
  const packageSize = addedPackageSize(line);
  const priority =
    line.priority == null ? undefined : priorityOfRank(line.priority);
  return {
    item: itemRefInputOf(line.item),
    ...(quantity && { quantity }),
    ...(line.unitLabel != null && { unitLabel: line.unitLabel }),
    ...(line.brand !== undefined && { brand: line.brand }),
    ...(packageSize && { packageSize }),
    ...(line.notes !== undefined && { notes: line.notes }),
    ...(line.categoryName !== undefined && { categoryName: line.categoryName }),
    ...(priority && { priority }),
    ...(line.positionKey != null && { positionKey: line.positionKey }),
    ...(line.pricing !== undefined && {
      pricing: pricingInputOf(line.pricing, quantity?.unit ?? PIECE_REF),
    }),
    ...(line.storePrefs !== undefined && { storePrefs: line.storePrefs }),
    ...(line.recipeContext && { recipeContext: line.recipeContext }),
  };
}

/** The unit an edit names: null sends a piece, as the API read a cleared unit. */
const editedUnit = (
  unit: UnitRef | null | undefined,
  line: ShoppingListItemRow,
): UnitRefInput => {
  if (unit === undefined) return lineUnitOf(line);
  return unit ?? PIECE_REF;
};

/**
 * An edit's amount: a new figure goes in the line's unit, a new unit with the
 * line's figure, or the 1 its form shows for a line with none.
 */
function updatedQuantity(
  { quantity, unit }: LineEdit,
  line: ShoppingListItemRow,
): Pick<LineUpdateInput, 'quantity'> {
  if (quantity === undefined && unit === undefined) return {};
  if (quantity === null) return { quantity: null };
  return {
    quantity: {
      value: quantity ?? line.quantity?.value ?? 1,
      unit: editedUnit(unit, line),
    },
  };
}

/** One package's size: null clears it, and a size states the line's unit unless it names one. */
function updatedPackageSize(
  { netWeight }: LineEdit,
  line: ShoppingListItemRow,
): Pick<LineUpdateInput, 'packageSize'> {
  if (!netWeight) return {};
  if (netWeight.netWeight == null) return { packageSize: null };
  const unit = netWeight.netWeightUnitId ?? line.packageSize?.unit.id;
  return unit
    ? { packageSize: { value: netWeight.netWeight, unit: { id: unit } } }
    : {};
}

/** The update of `line` an edit makes, each field it leaves out left as it is. */
export function lineUpdateInput(
  edit: LineEdit,
  line: ShoppingListItemRow,
): LineUpdateInput {
  const priority =
    edit.priority == null ? undefined : priorityOfRank(edit.priority);
  return {
    ...(edit.itemName !== undefined && { itemName: edit.itemName }),
    ...updatedQuantity(edit, line),
    // A cleared unit clears its label with it.
    ...(edit.unit === null && { unitLabel: null }),
    ...(edit.unitLabel !== undefined && { unitLabel: edit.unitLabel }),
    ...(edit.brand !== undefined && { brand: edit.brand }),
    ...updatedPackageSize(edit, line),
    ...(edit.notes !== undefined && { notes: edit.notes }),
    ...(edit.categoryName !== undefined && { categoryName: edit.categoryName }),
    ...(priority && { priority }),
    ...(edit.positionKey != null && { positionKey: edit.positionKey }),
    ...(edit.pricing !== undefined && {
      pricing: pricingInputOf(edit.pricing, editedUnit(edit.unit, line)),
    }),
    ...(edit.storePrefs !== undefined && { storePrefs: edit.storePrefs }),
    ...(edit.upc !== undefined && { upc: edit.upc }),
  };
}

/** What a move stocks, as sent: an amount naming no unit lands in the one the move names. */
export const movedAmountInput = ({
  amount,
  landsIn,
}: Pick<MoveToPantryInput, 'amount' | 'landsIn'>): StockAmountInput =>
  stockAmountInputOf(amount, landsIn);

/** What a move paid in all, as sent; the server records it exactly. */
export const movedPriceInput = (paid: Money | undefined) =>
  paid && currencyAmountInputOf(paid);

/** A move's portion definition under the API's names; none when it states none. */
export const movedProfileInput = ({
  measurementProfile,
}: Pick<MoveToPantryInput, 'measurementProfile'>) =>
  measurementProfile && measurementProfileInputOf(measurementProfile);
