import type { Amount } from '#domain/measure';
import {
  quantityIn,
  type MeasuringUnits,
} from '#entities/unit/domain/conversion';
import {
  takeFrom,
  type LineInDoubt,
  type StackInDoubt,
} from './deriveShoppingListFromMealPlan';
import type { FoodFound, FoodToConfirm } from './madeList';
import { servingStack, type HeldPantry } from './pantryCover';
import {
  COVERED_WITHIN,
  heldFor,
  neededInAll,
  whyListed,
  type Draw,
  type ServedNeed,
  type WhyListed,
} from './whyListed';

/** A line still to buy, as the list holds it now. */
export interface LineToBuy {
  readonly id: string;
  readonly amount: Amount | null;
  readonly notes: string | null;
}

interface CheckedRound {
  /** The stacks whose answers were recorded. */
  readonly recordedIds: ReadonlySet<string>;
  /** The pantry as those answers left it, with every stack the foods name. */
  readonly pantry: HeldPantry;
  readonly toBuy: readonly LineToBuy[];
  readonly today: string;
  readonly noteOf: (why: WhyListed) => string;
}

interface CheckOutcome {
  /** The food that is at home after all. */
  readonly off: readonly FoodFound[];
  /** The lines that stay with another reason than the one they give. */
  readonly notes: readonly { readonly lineId: string; readonly note: string }[];
  /** What is left to check. */
  readonly inDoubt: readonly FoodToConfirm[];
}

/** A stack as it is now, in doubt no more; none once it is gone. */
function stackNow(
  stack: StackInDoubt,
  { stacks, units, system }: HeldPantry,
): StackInDoubt[] {
  const now = stacks.find(({ id }) => id === stack.id);
  if (!now || now.heldQuantity <= 0) return [];
  const { held, available, freeShare } = stack;
  const serving = servingStack(now, null, system);
  const left = quantityIn(serving.held, held.unitId, units);
  const isCompared = available !== null && left !== null && held.quantity > 0;
  return [
    {
      ...serving,
      available: isCompared ? (available * left) / held.quantity : null,
      freeShare,
    },
  ];
}

/** What stock nobody doubted gives now of what the meals took of it. */
interface SureStock {
  readonly kept: readonly Draw[];
  /** What the meals took that is gone since. */
  readonly lost: readonly Amount[];
}

function sureStockNow(draws: readonly Draw[], pantry: HeldPantry): SureStock {
  const kept: Draw[] = [];
  const lost: Amount[] = [];
  // What no draw has taken yet of each stack, as a share of what it held then.
  const free = new Map<string, number>();
  for (const { stack, share, taken } of draws) {
    const [now] = stackNow({ ...stack, freeShare: 1 }, pantry);
    const part =
      now?.available && stack.available ? now.available / stack.available : 0;
    const freeShare = free.get(stack.id) ?? part;
    const took = Math.min(share, freeShare);
    free.set(stack.id, freeShare - took);
    const quantity = (taken.quantity * took) / share;
    if (now && took > 0) {
      kept.push({
        stack: now,
        share: took / part,
        taken: { ...taken, quantity },
      });
    }
    const gone = taken.quantity - quantity;
    if (gone > taken.quantity * COVERED_WITHIN) {
      lost.push({ ...taken, quantity: gone });
    }
  }
  return { kept, lost };
}

/**
 * What the checked stacks are asked for, and what they can't be: one answer
 * speaks for one amount, so what the sure stock lost counts where it adds to it.
 */
function askedOf(
  lines: readonly LineInDoubt[],
  lost: readonly Amount[],
  units: MeasuringUnits,
): { asked: Amount | null; others: readonly (Amount | null)[] } {
  const [first, ...rest] = lines.map(line => line.stillNeeded);
  let asked = first ?? null;
  const others = [...rest];
  for (const amount of lost) {
    const more = asked && quantityIn(amount, asked.unitId, units);
    if (asked && more !== null) {
      asked = { ...asked, quantity: asked.quantity + more };
    } else {
      others.push(amount);
    }
  }
  return { asked, others };
}

/** Whether the list asks for just what `added` put on it. */
const isAsAdded = (added: LineInDoubt, line: LineToBuy): boolean => {
  // The server counts a line added with no amount as one.
  if (!added.amount) return !line.amount || line.amount.quantity === 1;
  const { quantity, unitId } = added.amount;
  return (
    line.amount?.unitId === unitId &&
    Math.abs(line.amount.quantity - quantity) <= quantity * COVERED_WITHIN
  );
};

/** The line a food takes off with it: the only one, its own, and as added. */
const removableLine = (
  { lines }: FoodToConfirm,
  toBuy: readonly LineToBuy[],
): LineToBuy | undefined => {
  const [added, another] = lines;
  if (!added || another || added.isShared) return undefined;
  return toBuy.find(line => line.id === added.id && isAsAdded(added, line));
};

/** A need the stacks were not asked for. */
const unserved = (needed: Amount | null): ServedNeed => ({
  needed,
  isCovered: false,
  isCoveredIfThere: false,
  good: [],
  past: [],
  draws: [],
});

/**
 * What a round of answers changes on the list it was asked from. Food comes
 * off once what its stacks hold now, the checked ones still good on the last
 * day a meal needs it, reaches what the meals need; no answer has a rule of its
 * own. A line somebody else has a say in stays, and so does its amount.
 */
export function afterCheck(
  foods: readonly FoodToConfirm[],
  { recordedIds, pantry, toBuy, today, noteOf }: CheckedRound,
): CheckOutcome {
  const { units } = pantry;
  const off: FoodFound[] = [];
  const notes: CheckOutcome['notes'][number][] = [];
  const inDoubt: FoodToConfirm[] = [];
  for (const food of foods) {
    if (!food.stacks.some(({ id }) => recordedIds.has(id))) {
      inDoubt.push(food);
      continue;
    }
    const stacks = food.stacks.flatMap(stack =>
      stackNow(stack, pantry).map(now => ({
        ...now,
        isInDoubt: stack.isInDoubt && !recordedIds.has(stack.id),
      })),
    );
    const sure = sureStockNow(food.sureDraws, pantry);
    const { asked, others } = askedOf(food.lines, sure.lost, units);
    const served = takeFrom(
      { stacks },
      asked,
      food.neededUntil,
      new Map(stacks.map(({ id, freeShare }) => [id, freeShare])),
    );
    const needs: ServedNeed[] = [
      ...sure.kept.map(draw => ({
        ...unserved(draw.taken),
        isCovered: true,
        good: [draw.stack],
        draws: [draw],
      })),
      served,
      ...others.map(unserved),
    ];
    const isEnough = served.isCovered && others.length === 0;
    const line = isEnough ? removableLine(food, toBuy) : undefined;
    const held = heldFor(needs, units, { isToCheck: false });
    if (line) {
      const { name, itemId, source } = food;
      const needed = neededInAll(needs, units);
      off.push({
        lineId: line.id,
        food: { name, itemId, source, held, needed, isConfirmed: true },
      });
      continue;
    }
    const note = noteOf(
      isEnough
        ? { why: 'enough', held }
        : whyListed(needs, units, today) ?? { why: 'noneLeft' },
    );
    // A note that is not the one written is a person's.
    for (const { id, notes: written } of toBuy) {
      const isItsLine = food.lines.some(each => each.id === id);
      if (isItsLine && written === food.note && note !== written) {
        notes.push({ lineId: id, note });
      }
    }
    if (!isEnough && stacks.some(({ isInDoubt }) => isInDoubt)) {
      inDoubt.push({ ...food, note, stacks });
    }
  }
  return { off, notes, inDoubt };
}
