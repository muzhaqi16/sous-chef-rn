import type { Amount } from '#domain/measure';
import type { PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import { quantityIn } from '#entities/unit/domain/conversion';
import {
  isToCook,
  leftToBuy,
  stacksToCheck,
  takeFrom,
  type LineInDoubt,
  type PlannedNeed,
  type TakenElsewhere,
} from './deriveShoppingListFromMealPlan';
import type { FoodFound, FoodToConfirm } from './madeList';
import {
  servingStack,
  type HeldPantry,
  type ServingStack,
} from './pantryCover';
import {
  COVERED_WITHIN,
  heldFor,
  neededInAll,
  whyListed,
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
  /** A plan's meals as they are now; null for a plan the device does not hold. */
  readonly mealsOf: (
    mealPlanId: string,
  ) => readonly Pick<PlannedMeal, 'id' | 'isCompleted' | 'plannedOn'>[] | null;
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

/** The day a meal is to be cooked on; null once it is cooked, past or off its plan. */
function dayToCook(
  { source, plannedOn }: Pick<PlannedNeed, 'plannedOn' | 'source'>,
  { mealsOf, today }: Pick<CheckedRound, 'mealsOf' | 'today'>,
): string | null {
  const meals = mealsOf(source.mealPlanId);
  const meal = meals
    ? meals.find(({ id }) => id === source.mealPlanItemId)
    : { plannedOn, isCompleted: false };
  return meal && isToCook(meal, today) ? meal.plannedOn : null;
}

/** A stack as it is now; none once it is gone. */
function stackNow(
  { id, held, available, isInDoubt }: ServingStack,
  { recordedIds, pantry }: Pick<CheckedRound, 'pantry' | 'recordedIds'>,
): ServingStack[] {
  const { stacks, units, system } = pantry;
  const now = stacks.find(stack => stack.id === id);
  if (!now || now.heldQuantity <= 0) return [];
  const serving = servingStack(now, null, system);
  const left = quantityIn(serving.held, held.unitId, units);
  const isCompared = available !== null && left !== null && held.quantity > 0;
  return [
    {
      ...serving,
      available: isCompared ? (available * left) / held.quantity : null,
      isInDoubt: isInDoubt && !recordedIds.has(id),
    },
  ];
}

/** The share of each stack the meals other foods are for leave of it. */
function freeShares(
  taken: readonly TakenElsewhere[],
  { stacks, units, system }: HeldPantry,
): Map<string, number> {
  const free = new Map<string, number>();
  for (const { stackId, taken: amount } of taken) {
    const now = stacks.find(({ id }) => id === stackId);
    if (!now || now.heldQuantity <= 0) continue;
    const { held } = servingStack(now, null, system);
    const took = quantityIn(amount, held.unitId, units) ?? 0;
    const share = (free.get(stackId) ?? 1) - took / held.quantity;
    free.set(stackId, Math.max(share, 0));
  }
  return free;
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

/**
 * What a round of answers changes on the list it was asked from: food comes off
 * once its stacks, as they are now, cover the meals still to cook by the rule
 * that made the list. A line somebody else has a say in stays as it is.
 */
export function afterCheck(
  foods: readonly FoodToConfirm[],
  round: CheckedRound,
): CheckOutcome {
  const { recordedIds, pantry, toBuy, today, noteOf } = round;
  const { units } = pantry;
  const off: FoodFound[] = [];
  const notes: CheckOutcome['notes'][number][] = [];
  const inDoubt: FoodToConfirm[] = [];
  for (const food of foods) {
    if (![...stacksToCheck(food)].some(id => recordedIds.has(id))) {
      inDoubt.push(food);
      continue;
    }
    const needs = food.needs
      .flatMap((need): PlannedNeed[] => {
        const plannedOn = dayToCook(need, round);
        const stacks = need.cover.stacks.flatMap(stack =>
          stackNow(stack, round),
        );
        return plannedOn === null
          ? []
          : [{ ...need, plannedOn, cover: { ...need.cover, stacks } }];
      })
      .sort((a, b) => a.plannedOn.localeCompare(b.plannedOn));
    // No meal is left to need it, so whether to buy it is the person's to say.
    if (needs.length === 0) continue;

    const free = freeShares(
      food.takenElsewhere.filter(each => dayToCook(each, round) !== null),
      pantry,
    );
    const served = needs.map(need => takeFrom(need, free));
    const isEnough = leftToBuy(served, units).lines.length === 0;
    const line = isEnough ? removableLine(food, toBuy) : undefined;
    const held = heldFor(served, units, { isToCheck: false });
    if (line) {
      const { name, itemId, source } = food;
      const needed = neededInAll(served, units);
      off.push({
        lineId: line.id,
        food: { name, itemId, source, held, needed, isConfirmed: true },
      });
      continue;
    }
    const note = noteOf(
      isEnough
        ? { why: 'enough', held }
        : whyListed(served, units, today) ?? { why: 'noneLeft' },
    );
    for (const { id, notes: written } of toBuy) {
      const isItsLine = food.lines.some(each => each.id === id);
      const isOurs = written !== null && food.notes.includes(written);
      if (isItsLine && isOurs && note !== written) {
        notes.push({ lineId: id, note });
      }
    }
    if (!isEnough && stacksToCheck({ needs }).size > 0) {
      const written = [...new Set([...food.notes, note])];
      inDoubt.push({ ...food, notes: written, needs });
    }
  }
  return { off, notes, inDoubt };
}
