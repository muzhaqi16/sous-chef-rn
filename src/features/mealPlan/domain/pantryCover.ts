import type { ExpiryKind } from '#domain/expiry';
import type { Amount } from '#domain/measure';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import {
  quantityIn,
  type MeasuringUnits,
} from '#entities/unit/domain/conversion';

/** A stack holding food that could serve an ingredient. */
export interface ServingStack {
  readonly id: string;
  /** What it holds in the unit needed; null when nothing says how the two compare. */
  readonly available: number | null;
  readonly expiresOn: string | null;
  readonly expiryKind: ExpiryKind | null;
}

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
  readonly itemId: string | null;
  /** Null when the recipe states no amount. */
  readonly needed: Amount | null;
}

/** Answers what the pantry has for an ingredient. */
export type PantryCover = (asked: IngredientAsked) => IngredientCover;

/** A stack as the device holds it. */
export type HeldStack = Pick<
  PantryItem,
  'id' | 'itemId' | 'unitId' | 'heldQuantity' | 'expiresOn' | 'expiryKind'
>;

/** How the server matched one line of a recipe to the pantry. */
export interface LineMatch {
  /** The stack it would draw first; null when none serves the line. */
  readonly stackId: string | null;
  /** What that stack holds, none of it included; null when it cannot be compared. */
  readonly available: Amount | null;
  readonly otherStackIds: readonly string[];
}

/** The server's answer for one recipe at one number of servings. */
export interface RecipeMatches {
  readonly recipeId: string;
  readonly servings: number;
  /** By recipe line. */
  readonly lines: ReadonlyMap<string, LineMatch>;
  /** The lines the home lacks, pantry basics left out. */
  readonly missing: ReadonlySet<string>;
}

const NOTHING: IngredientCover = { stacks: [], isUnheldBasic: false };

const inNeededUnit = (
  held: Amount,
  needed: Amount | null,
  units: MeasuringUnits,
): number | null =>
  needed ? quantityIn(held, needed.unitId, units) : held.quantity;

const servingStack = (
  { id, expiresOn, expiryKind }: HeldStack,
  available: number | null,
): ServingStack => ({ id, available, expiresOn, expiryKind });

/** A pantry nobody looked in: everything is to buy. */
export const uncheckedCover: PantryCover = () => NOTHING;

/** The device's own match: the stacks of the very item a line names. */
export const deviceCover =
  (stacks: readonly HeldStack[], units: MeasuringUnits): PantryCover =>
  ({ itemId, needed }) => ({
    stacks: stacks
      .filter(stack => stack.itemId === itemId && stack.heldQuantity > 0)
      .map(stack =>
        servingStack(
          stack,
          inNeededUnit(
            { quantity: stack.heldQuantity, unitId: stack.unitId },
            needed,
            units,
          ),
        ),
      ),
    isUnheldBasic: false,
  });

/**
 * The server's match, which knows two products of one food for the same thing.
 * It answers an amount for the stack it would draw first; another is read off
 * its row. A stack the device does not hold is gone.
 */
export function serverCover(
  answers: readonly RecipeMatches[],
  stacks: readonly HeldStack[],
  units: MeasuringUnits,
): PantryCover {
  const held = new Map(stacks.map(stack => [stack.id, stack]));
  return ({ recipeId, servings, ingredientId, needed }) => {
    const answer = answers.find(
      each => each.recipeId === recipeId && each.servings === servings,
    );
    // A line written here that the server has not taken yet has no match.
    const match = answer?.lines.get(ingredientId);
    if (!answer || !match) return NOTHING;
    const { available, stackId } = match;
    const drawnId = available?.quantity === 0 ? null : stackId;
    const first = drawnId === null ? undefined : held.get(drawnId);
    const others = match.otherStackIds
      .flatMap(id => held.get(id) ?? [])
      .filter(stack => stack.heldQuantity > 0);
    return {
      stacks: [
        ...(first
          ? [
              servingStack(
                first,
                available && inNeededUnit(available, needed, units),
              ),
            ]
          : []),
        ...others.map(stack =>
          servingStack(
            stack,
            inNeededUnit(
              { quantity: stack.heldQuantity, unitId: stack.unitId },
              needed,
              units,
            ),
          ),
        ),
      ],
      isUnheldBasic: drawnId === null && !answer.missing.has(ingredientId),
    };
  };
}
