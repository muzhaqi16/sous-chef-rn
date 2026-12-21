import type { Money } from '#domain/money';
import { snapStock } from '#entities/pantryItem/domain/stockDisplay';
import { quantityIn } from '#entities/unit/domain/conversion';
import { pieceUnitIn } from '#entities/unit/domain/pieceUnit';
import type { CountedUnit } from '#entities/unit/domain/unit';

/** How much of a food; `unitId` null where no unit is named. */
interface LineAmount {
  readonly quantity: number;
  readonly unitId: string | null;
}

/** What an add to a list changes of a line. */
export interface LineFigures {
  /** One naming no unit counts pieces. */
  readonly amount: LineAmount | null;
  /** What one of its unit is expected to cost. */
  readonly estimate: Money | null;
  readonly notes: string | null;
}

/** What an add states; a figure left out says nothing of the line's own. */
export interface LineAddition {
  /** One naming no unit counts in the line's. */
  readonly amount: LineAmount;
  readonly estimate?: Money | null | undefined;
  readonly notes?: string | null | undefined;
}

/**
 * The line a list holds of a food once more of it is added, by the API's rule.
 * One still to buy adds up in its own unit, and notes what no unit factor
 * converts. One bought, or stating no amount, takes the add's amount.
 */
export function lineAfterAdding(
  held: LineFigures & { readonly isBought: boolean },
  added: LineAddition,
  units: ReadonlyMap<string, CountedUnit>,
  written: (quantity: number) => string,
): LineFigures {
  const { quantity, unitId } = added.amount;
  const pieceId = pieceUnitIn(units.values())?.id ?? null;
  const heldIn = held.amount?.unitId ?? pieceId;
  const notes = added.notes ?? held.notes;

  if (held.isBought || !held.amount) {
    const takes = unitId ?? pieceId;
    const perHeld =
      heldIn === null || takes === null
        ? null
        : quantityIn({ quantity: 1, unitId: takes }, heldIn, units);
    const kept =
      held.estimate && perHeld !== null
        ? { ...held.estimate, amount: held.estimate.amount * perHeld }
        : null;
    return {
      amount: added.amount,
      estimate: added.estimate === undefined ? kept : added.estimate,
      notes,
    };
  }

  const ofOne =
    unitId === null || heldIn === null
      ? 1
      : quantityIn({ quantity: 1, unitId }, heldIn, units);
  if (ofOne !== null) {
    return {
      amount: {
        ...held.amount,
        quantity: snapStock(held.amount.quantity + quantity * ofOne),
      },
      estimate:
        added.estimate === undefined
          ? held.estimate
          : added.estimate && {
              ...added.estimate,
              amount: added.estimate.amount / ofOne,
            },
      notes,
    };
  }
  const symbol = units.get(unitId ?? '')?.symbol ?? '';
  const { estimate } = added;
  return {
    amount: held.amount,
    estimate: estimate === null ? null : held.estimate,
    notes: [
      notes,
      `+ ${written(quantity)} ${symbol}`.trim(),
      estimate &&
        `est. ${estimate.amount} ${estimate.currencyCode} per 1 ${symbol}`,
    ]
      .filter(Boolean)
      .join('; '),
  };
}
