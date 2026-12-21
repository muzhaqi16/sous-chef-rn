/** What a line's prices and bought amount become when its unit changes. */
import { decimalOf, RATE_SCALE } from '#entities/currency/moneyInput';
import { snapStock } from '#entities/pantryItem/domain/stockDisplay';
import { lineUnitIdOf } from '#entities/shoppingList/lineQuantity';
import type { ShoppingListItemFields } from '#entities/shoppingList/listRows.generated';
import { quantityIn } from '#entities/unit/domain/conversion';
import { pieceUnitIn } from '#entities/unit/domain/pieceUnit';
import { figureIn, type UnitIndex } from '#entities/unit/unitData';

type LineFigures = Pick<
  ShoppingListItemFields,
  'quantity' | 'priceEstimate' | 'purchaseInfo'
>;
type LinePrice = LineFigures['priceEstimate']['unitPrice'];

/**
 * `line`'s estimate, price paid and amount bought for one of `unitId`, as the
 * server restates them. Null where one of them does not convert, which the
 * server refuses. An estimate the same edit states is in the new unit already.
 */
export function restatedFigures(
  line: LineFigures,
  unitId: string,
  units: UnitIndex,
  { statesEstimate }: { statesEstimate: boolean },
): Pick<LineFigures, 'priceEstimate' | 'purchaseInfo'> | null {
  const { priceEstimate, purchaseInfo } = line;
  const { unitPrice: paid, purchasedQuantity } = purchaseInfo;
  const estimate = statesEstimate ? null : priceEstimate.unitPrice;
  const pieceId = pieceUnitIn(units.values())?.id;
  // A line naming no unit counts pieces, as every write sends it.
  const from = lineUnitIdOf(line.quantity) ?? pieceId;
  const to = unitId === '' ? pieceId : unitId;
  if (from === to || !(estimate || paid || purchasedQuantity)) {
    return { priceEstimate, purchaseInfo };
  }
  const size =
    from && to ? quantityIn({ quantity: 1, unitId: to }, from, units) : null;
  if (!size) return null;
  const restated = (price: LinePrice): LinePrice =>
    price && {
      ...price,
      money: {
        ...price.money,
        amount: decimalOf(Number(price.money.amount) * size, RATE_SCALE),
      },
      per: figureIn(1, unitId),
    };
  return {
    priceEstimate: { ...priceEstimate, unitPrice: restated(estimate) },
    purchaseInfo: {
      ...purchaseInfo,
      unitPrice: restated(paid),
      purchasedQuantity:
        purchasedQuantity &&
        figureIn(snapStock(purchasedQuantity.value / size), unitId),
    },
  };
}
