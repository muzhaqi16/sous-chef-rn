import { isStillUsable, readExpiry, type ExpiryKind } from '#domain/expiry';
import type { Amount, ReadingSystem } from '#domain/measure';
import {
  servesFood,
  stacksOfFood,
  type FoodMatching,
} from '#entities/pantryItem/domain/foodStacks';
import {
  isKeptFrozen,
  type PantryItem,
} from '#entities/pantryItem/domain/pantryItem';
import type {
  StockConfidence,
  StockDoubtReason,
} from '#entities/pantryItem/domain/stockCheck';
import {
  stackHeldIn,
  type StackContents,
} from '#entities/pantryItem/domain/stackAmount';
import { leftReadingOf } from '#entities/pantryItem/domain/stockDisplay';
import {
  quantityIn,
  type MeasuringUnits,
} from '#entities/unit/domain/conversion';

/** A stack holding food that could serve an ingredient. */
export interface ServingStack {
  readonly id: string;
  /** What it holds, as the pantry shows it. */
  readonly shown: Amount;
  /** The same, by what its packages hold where that is known: what it holds later is set against it. */
  readonly held: Amount;
  /** What it holds in the unit needed; null when nothing says how the two compare. */
  readonly available: number | null;
  readonly expiresOn: string | null;
  readonly expiryKind: ExpiryKind | null;
  readonly isKeptFrozen: boolean;
  /** Probably gone, as the server judges it: it covers nothing. */
  readonly isInDoubt: boolean;
}

/** Whether a stack may still be cooked on `day`. */
export const isGoodOn = (
  { expiresOn, expiryKind, isKeptFrozen: frozen }: ServingStack,
  day: string,
): boolean => isStillUsable(readExpiry(expiresOn, expiryKind, day, frozen));

/** What the pantry has for one ingredient of a planned meal. */
export interface IngredientCover {
  /** In the order a cook draws them. */
  readonly stacks: readonly ServingStack[];
  /** Salt, oil and the like, with none held: something to check, not to buy. */
  readonly isUnheldBasic: boolean;
}

/** An ingredient of a planned meal, as the pantry is asked about it. */
export interface IngredientAsked {
  readonly recipeId: string;
  readonly servings: number;
  readonly ingredientId: string;
  readonly name: string;
  readonly itemId: string | null;
  /** Salt, oil and the like, which a cook is taken to have. */
  readonly isBasic: boolean;
  /** Null when the recipe states no amount. */
  readonly needed: Amount | null;
}

/** Answers what the pantry has for an ingredient. */
export type PantryCover = (asked: IngredientAsked) => IngredientCover;

/** A stack as the device holds it. */
export type HeldStack = StackContents &
  Pick<
    PantryItem,
    | 'id'
    | 'itemId'
    | 'foodId'
    | 'broaderFoodIds'
    | 'name'
    | 'amountLeft'
    | 'expiresOn'
    | 'expiryKind'
    | 'createdAt'
    | 'storageState'
    | 'storageLocationType'
    | 'itemStorageState'
    | 'wasPastDateWhenFrozen'
  >;

/** The pantry a cover is read from. */
export interface HeldPantry {
  readonly stacks: readonly HeldStack[];
  readonly units: MeasuringUnits;
  /** The system the person reads its amounts in. */
  readonly system: ReadingSystem;
}

/** How sure the server is that a stack holds what it records, and why not. */
interface JudgedStock {
  readonly level: StockConfidence;
  /** Every reason that holds at `level`. */
  readonly reasons: readonly StockDoubtReason[];
}

/** How the server matched one line of a recipe to the pantry. */
export interface LineMatch {
  /** Salt, oil and the like, which the pantry has no stack of. */
  readonly isUntrackedBasic: boolean;
  /**
   * Every stack that serves the line, in the order a cook draws them, holding
   * `held` in the line's unit: null when that unit cannot express it.
   */
  readonly stacks: readonly {
    readonly id: string;
    readonly held: Amount | null;
    readonly confidence: JudgedStock | null;
  }[];
}

/** The server's answer for one recipe at one number of servings. */
export interface RecipeMatches {
  readonly recipeId: string;
  readonly servings: number;
  /** By recipe line. */
  readonly lines: ReadonlyMap<string, LineMatch>;
}

const NOTHING: IngredientCover = { stacks: [], isUnheldBasic: false };

const inNeededUnit = (
  held: Amount,
  needed: Amount | null,
  units: MeasuringUnits,
): number | null =>
  needed ? quantityIn(held, needed.unitId, units) : held.quantity;

/**
 * Whether the server thinks a stack is probably gone. Its date alone does not
 * say so for food that keeps past it, which the server doubts from the next day.
 */
function isInDoubt(stack: HeldStack, confidence: JudgedStock | null): boolean {
  if (confidence?.level !== 'LOW') return false;
  const keepsPastDate =
    stack.expiryKind === 'LONG_LIFE_ESTIMATE' || isKeptFrozen(stack);
  return confidence.reasons.some(
    reason => reason !== 'PAST_EXPIRY' || !keepsPastDate,
  );
}

/** A stack of the pantry, holding `available` in the unit needed. */
export const servingStack = (
  stack: HeldStack,
  available: number | null,
  system: ReadingSystem,
  confidence: JudgedStock | null = null,
): ServingStack => {
  const { value: quantity, unitId } = leftReadingOf(stack, system);
  const { remaining } = stack;
  return {
    id: stack.id,
    shown: { quantity, unitId },
    held: remaining
      ? { quantity: remaining.value, unitId: remaining.unitId }
      : { quantity: stack.heldQuantity, unitId: stack.unitId },
    available,
    expiresOn: stack.expiresOn,
    expiryKind: stack.expiryKind,
    isKeptFrozen: isKeptFrozen(stack),
    isInDoubt: isInDoubt(stack, confidence),
  };
};

/** A pantry nobody looked in: everything is to buy. */
export const uncheckedCover: PantryCover = () => NOTHING;

/** The device's own match: the stacks of the food a line names. */
export const deviceCover =
  (
    { stacks, units, system }: HeldPantry,
    matching: FoodMatching,
  ): PantryCover =>
  ({ needed, isBasic, ...food }) => ({
    stacks: stacksOfFood(stacks, food, matching).map(stack =>
      servingStack(
        stack,
        stackHeldIn(stack, needed?.unitId ?? stack.unitId, units),
        system,
      ),
    ),
    // One used up is known to be out, so it is bought like any food.
    isUnheldBasic:
      isBasic && !stacks.some(stack => servesFood(stack, food, matching)),
  });

/**
 * The server's match, which knows two products of one food for the same thing
 * and states each stack in the line's unit. A stack the device does not hold,
 * or holds none of, is gone.
 */
export function serverCover(
  answers: readonly RecipeMatches[],
  { stacks, units, system }: HeldPantry,
): PantryCover {
  const held = new Map(stacks.map(stack => [stack.id, stack]));
  return ({ recipeId, servings, ingredientId, needed }) => {
    const answer = answers.find(
      each => each.recipeId === recipeId && each.servings === servings,
    );
    // A line written here that the server has not taken yet has no match.
    const match = answer?.lines.get(ingredientId);
    if (!match) return NOTHING;
    const serving = match.stacks.flatMap(({ id, held: amount, confidence }) => {
      const stack = held.get(id);
      if (!stack || stack.heldQuantity <= 0 || amount?.quantity === 0)
        return [];
      const available = amount && inNeededUnit(amount, needed, units);
      return [servingStack(stack, available, system, confidence)];
    });
    return { stacks: serving, isUnheldBasic: match.isUntrackedBasic };
  };
}
