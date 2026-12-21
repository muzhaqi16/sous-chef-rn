import type { Amount } from '#domain/measure';
import {
  stacksOfFood,
  type FoodStack,
} from '#entities/pantryItem/domain/foodStacks';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import {
  stackHeldIn,
  type StackContents,
} from '#entities/pantryItem/domain/stackAmount';
import { snapStock } from '#entities/pantryItem/domain/stockDisplay';
import type {
  IngredientMatch,
  IngredientUnit,
  RecipeIngredient,
} from '#entities/recipe/domain/recipe';
import type { MeasuringUnits } from '#entities/unit/domain/conversion';

/** One draw a reviewed cook states: an amount of a line, from one stack. */
export interface CookUsage {
  readonly recipeIngredientId: string;
  readonly pantryItemId: string;
  readonly actualQuantity: number;
  readonly actualUnitId: string;
  /** The swap it is a part of, drawn in place of the line. */
  readonly substituteId?: string;
}

/** A swap the cook can use instead of a missing ingredient. */
export interface CookSubstitute {
  id: string;
  /** Its parts, worded for the chip. */
  label: string;
  /** The parts the pantry holds, each drawn from the stack named. */
  parts: {
    key: string;
    text: string;
    stack: PantryItem;
    quantity: number;
    unitId: string;
  }[];
}

export interface EditableMatch {
  match: IngredientMatch;
  /** The recipe's line the match is for, the held row first. */
  ingredient: RecipeIngredient;
  /** The server's pick, as the pantry holds it. */
  matchedStack: PantryItem | null;
  /** Every stack that could serve the ingredient, the server's pick first. */
  stackOptions: PantryItem[];
  /** The stack the deduction draws on: the server's pick until the user picks. */
  selectedStack: PantryItem | null;
  /** Null while the recipe states no amount and the cook has stated none. */
  adjustedQuantity: number | null;
  adjustedUnitId: string | null;
  isIncluded: boolean;
  /** Swaps for an ingredient the pantry does not cover, parts held first. */
  substitutes: CookSubstitute[];
  /** The swap the cook picked; its parts are drawn and the ingredient is not. */
  selectedSubstitute: CookSubstitute | null;
  /** `isIncluded` before a swap was picked, restored when it is unpicked. */
  includedBeforeSubstitute: boolean;
}

export type MatchUpdate = Partial<
  Pick<
    EditableMatch,
    | 'adjustedQuantity'
    | 'isIncluded'
    | 'selectedStack'
    | 'selectedSubstitute'
    | 'includedBeforeSubstitute'
  >
>;

export interface MatchSummary {
  total: number;
  available: number;
  partial: number;
  missing: number;
  included: number;
}

type AvailabilityStatus = 'available' | 'partial' | 'missing';

/** A stack that serves a line, holding `held` in the line's unit: null when that unit cannot express it. */
export interface LineStack {
  readonly id: string;
  readonly held: Amount | null;
}

/**
 * The stack a cook draws first: the first, in draw order, known to hold some,
 * else the first whose amount can't be compared, else the first.
 */
export const firstDrawn = (stacks: readonly LineStack[]): LineStack | null =>
  stacks.find(({ held }) => held !== null && held.quantity > 0) ??
  stacks.find(({ held }) => held === null) ??
  stacks[0] ??
  null;

/**
 * Whether the review's one draw covers a line: the pantry covers it once the
 * lines before take their share, and the stack drawn holds all of it alone.
 */
export function coversAlone(
  isCovered: boolean,
  drawn: LineStack | null,
  needed: Amount | null,
): boolean {
  if (!isCovered || !drawn) return false;
  if (!needed) return true;
  const { held } = drawn;
  return (
    held !== null &&
    held.unitId === needed.unitId &&
    held.quantity >= needed.quantity
  );
}

/** The pantry as a phone with no account matches a recipe to it. */
export interface PhonePantry {
  readonly stacks: readonly (FoodStack & StackContents)[];
  /** The stacks with a package opened. */
  readonly opened: ReadonlySet<string>;
  readonly units: MeasuringUnits;
  /** What an amount with no unit counts in: 3 eggs. */
  readonly piece: IngredientUnit | null;
}

/**
 * Each line's draw where no server matches it: the stacks of its food, the one
 * a use would take from first, at `scale` times the amount written. A line
 * finds what the lines before it leave.
 */
export function matchesOnPhone(
  lines: readonly Pick<
    RecipeIngredient,
    'id' | 'name' | 'quantity' | 'unit' | 'item'
  >[],
  scale: number,
  { stacks, opened, units, piece }: PhonePantry,
): IngredientMatch[] {
  // The share of each stack no line before has taken.
  const free = new Map<string, number>();
  const shareOf = (stackId: string) => free.get(stackId) ?? 1;
  return lines.map(({ id, name, quantity, unit: stated, item }) => {
    const unit = stated ?? piece;
    const needed =
      unit && quantity !== null && quantity > 0
        ? { quantity: snapStock(quantity * scale), unitId: unit.id }
        : null;
    const serving = stacksOfFood(
      stacks,
      { itemId: item?.id ?? null, name },
      { byName: true, opened },
    ).map((stack): LineStack => {
      const unitId = needed?.unitId ?? stack.unitId;
      const held = stackHeldIn(stack, unitId, units);
      return {
        id: stack.id,
        // Rounded, so float noise is neither stock left nor a shortage.
        held:
          held === null
            ? null
            : { quantity: snapStock(held * shareOf(stack.id)), unitId },
      };
    });
    const drawn = firstDrawn(serving);
    if (needed && drawn?.held) {
      const { quantity: left } = drawn.held;
      const used = left > 0 ? Math.min(1, needed.quantity / left) : 1;
      free.set(drawn.id, shareOf(drawn.id) * (1 - used));
    }
    return {
      ingredientId: id,
      isAvailable: coversAlone(true, drawn, needed),
      suggestedQuantity: needed?.quantity ?? null,
      suggestedUnit: needed && unit,
      matchedStackId: drawn?.id ?? null,
      alternativeStackIds: serving.flatMap(stack =>
        stack === drawn ? [] : [stack.id],
      ),
    };
  });
}

/** `missing` is no stack held, or an empty one. */
export function getAvailabilityStatus({
  match,
  matchedStack,
}: {
  match: Pick<IngredientMatch, 'isAvailable'>;
  matchedStack: Pick<PantryItem, 'amountLeft'> | null;
}): AvailabilityStatus {
  if (!matchedStack) return 'missing';
  if (match.isAvailable) return 'available';
  // `availableQuantity` is null when the recipe's unit cannot express the
  // stack (a loaf against a pound), so what the stack holds decides these two.
  if (matchedStack.amountLeft.value > 0) return 'partial';
  return 'missing';
}

/** How many lines the pantry covers, in part or not at all, and are drawn. */
export function matchSummaryOf(
  matches: readonly Pick<
    EditableMatch,
    'match' | 'matchedStack' | 'isIncluded'
  >[],
): MatchSummary {
  const summary: MatchSummary = {
    total: matches.length,
    available: 0,
    partial: 0,
    missing: 0,
    included: 0,
  };
  for (const line of matches) {
    summary[getAvailabilityStatus(line)] += 1;
    if (line.isIncluded) summary.included += 1;
  }
  return summary;
}
