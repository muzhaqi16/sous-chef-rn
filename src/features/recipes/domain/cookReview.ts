import type { Amount, Measure } from '#domain/measure';
import {
  stacksOfFood,
  type FoodStack,
} from '#entities/pantryItem/domain/foodStacks';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import {
  shareOfMeasure,
  stackHeldIn,
  type StackContents,
} from '#entities/pantryItem/domain/stackAmount';
import { snapStock } from '#entities/pantryItem/domain/stockDisplay';
import type {
  IngredientUnit,
  RecipeIngredient,
} from '#entities/recipe/domain/recipe';
import {
  quantityIn,
  type MeasuringUnits,
} from '#entities/unit/domain/conversion';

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

/** A stack that serves a line, holding `held` in the line's unit: null when that unit cannot express it. */
export interface LineStack {
  readonly id: string;
  readonly held: Amount | null;
}

/** How the pantry serves one of a recipe's lines. */
export interface LineMatch {
  readonly ingredientId: string;
  /** Null when the recipe states no amount. */
  readonly needed: Amount | null;
  /** Every stack that serves it, in the order a cook draws them. */
  readonly stacks: readonly LineStack[];
  /** The stacks cover it once the lines before it take their share. */
  readonly isCovered: boolean;
  /** A basic, such as salt or water, the pantry does not track. */
  readonly isUntrackedBasic: boolean;
}

/** What the person set on a line; what is left out follows the pantry. */
export interface LineChoice {
  readonly stackId?: string;
  /** Null once they cleared it: the line then takes nothing. */
  readonly amount?: Amount | null;
  readonly isIncluded?: boolean;
  readonly substituteId?: string | null;
}

/** One thing the person sets on a line. */
export type LineChange =
  | { readonly stackId: string }
  /** Undefined takes the choice back: the line follows the pantry again. */
  | { readonly amount: Amount | null | undefined }
  | { readonly isIncluded: boolean }
  | { readonly substituteId: string | null };

/** A stack a line can be drawn from, as the pantry holds it now. */
export interface StackOption {
  readonly stack: PantryItem;
  readonly held: Amount | null;
}

/**
 * Where the sheet shows a line: a question to look at, one that takes its
 * amount, or one a cook leaves alone unless asked.
 */
export type LinePlace = 'look' | 'ready' | 'aside';

/** A line of the cook sheet: the pantry's proposal with the person's choice on it. */
export interface CookLine {
  readonly ingredient: RecipeIngredient;
  readonly needed: Amount | null;
  /** By the pantry's proposal alone, so a line stays put while it is edited. */
  readonly place: LinePlace;
  readonly options: readonly StackOption[];
  readonly option: StackOption | null;
  /** What it takes from `option`; null while nobody can say. */
  readonly amount: Amount | null;
  readonly isIncluded: boolean;
  readonly substitutes: readonly CookSubstitute[];
  /** The swap picked: its parts are drawn and the ingredient is not. */
  readonly substitute: CookSubstitute | null;
  readonly isChanged: boolean;
}

/**
 * The stack a cook draws first: the first, in draw order, known to hold some,
 * else the first whose amount can't be compared, else the first.
 */
export const firstDrawn = <S extends Pick<LineStack, 'held'>>(
  stacks: readonly S[],
): S | null =>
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
  drawn: Pick<LineStack, 'held'> | null,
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
): LineMatch[] {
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
      needed,
      stacks: serving,
      // `held` is already what the lines before it left.
      isCovered: true,
      // Only the server knows which foods are basics.
      isUntrackedBasic: false,
    };
  });
}

/** The stacks a line can be drawn from: an empty one would only fail the cook. */
export const stackOptionsOf = (
  { stacks }: Pick<LineMatch, 'stacks'>,
  stackOf: (id: string) => PantryItem | undefined,
): StackOption[] =>
  stacks.flatMap(({ id, held }) => {
    const stack = stackOf(id);
    const holdsSome = held === null || held.quantity > 0;
    return stack && stack.heldQuantity > 0 && holdsSome
      ? [{ stack, held }]
      : [];
  });

/** Where a line shows, by the stack the pantry proposes for it. */
export function placeOf(
  { needed, isUntrackedBasic }: Pick<LineMatch, 'needed' | 'isUntrackedBasic'>,
  { isOptional }: Pick<RecipeIngredient, 'isOptional'>,
  proposed: Pick<StackOption, 'held'> | null,
): LinePlace {
  if (isOptional || needed === null || isUntrackedBasic) return 'aside';
  return proposed?.held ? 'ready' : 'look';
}

/** A line as the sheet shows it, on the stacks the pantry holds now. */
export function cookLineOf(
  match: LineMatch,
  ingredient: RecipeIngredient,
  options: readonly StackOption[],
  substitutes: readonly CookSubstitute[],
  choice: LineChoice = {},
): CookLine {
  const { needed } = match;
  const proposed = firstDrawn(options);
  const option =
    options.find(({ stack }) => stack.id === choice.stackId) ?? proposed;
  const substitute =
    substitutes.find(({ id }) => id === choice.substituteId) ?? null;
  // An amount in the recipe's unit stands only on a stack that unit can measure.
  const measures = (amount: Amount | null) =>
    amount !== null && (amount.unitId !== needed?.unitId || !!option?.held);
  const stated = choice.amount === undefined ? needed : choice.amount;
  return {
    ingredient,
    needed,
    place: placeOf(match, ingredient, proposed),
    options,
    option,
    amount: measures(stated) ? stated : null,
    isIncluded:
      substitute !== null ||
      (choice.isIncluded ??
        (needed !== null && !ingredient.isOptional && option !== null)),
    substitutes,
    substitute,
    isChanged: Object.keys(choice).length > 0,
  };
}

/** `choice` with the person's `change` on a line that needs `needed`. */
export function withChange(
  choice: LineChoice,
  change: LineChange,
  needed: Amount | null,
): LineChoice {
  if ('substituteId' in change) return { ...choice, ...change };
  if ('isIncluded' in change) {
    return { ...choice, ...change, substituteId: null };
  }
  const included = { isIncluded: true, substituteId: null };
  if ('amount' in change) return { ...choice, ...change, ...included };
  // A quarter of the jar left behind says nothing about the bag picked.
  const { amount, ...rest } = choice;
  const carries = amount && amount.unitId === needed?.unitId;
  return { ...rest, ...(carries && { amount }), ...change, ...included };
}

/** What a line takes from the pantry: nothing until its stack and amount are known. */
export function drawsOf({
  ingredient,
  option,
  amount,
  isIncluded,
  substitute,
}: CookLine): CookUsage[] {
  if (!isIncluded) return [];
  if (substitute) {
    return substitute.parts.map(({ stack, quantity, unitId }) => ({
      recipeIngredientId: ingredient.id,
      pantryItemId: stack.id,
      actualQuantity: quantity,
      actualUnitId: unitId,
      substituteId: substitute.id,
    }));
  }
  if (!option || !amount || amount.quantity <= 0) return [];
  return [
    {
      recipeIngredientId: ingredient.id,
      pantryItemId: option.stack.id,
      actualQuantity: amount.quantity,
      actualUnitId: amount.unitId,
    },
  ];
}

/**
 * Whether the pantry gives nothing for a line that needs some, and not because
 * the person said so: no stack holds it, or none its amount can be compared to.
 */
export const isLeftOut = (line: CookLine): boolean =>
  line.place !== 'aside' &&
  drawsOf(line).length === 0 &&
  (!line.option || (line.isIncluded && !line.option.held));

/** Whether a line asks its stack for more than it holds: it takes what is left. */
export const takesAllLeft = ({
  option,
  amount,
}: Pick<CookLine, 'option' | 'amount'>): boolean =>
  !!amount &&
  !!option?.held &&
  option.held.unitId === amount.unitId &&
  option.held.quantity < amount.quantity;

/**
 * What an amount comes to inside its package (2 tbsp or a quarter of a jar is
 * so many grams), where its own unit does not say; null where it does.
 */
export function insideUsed(
  { option, amount }: Pick<CookLine, 'option' | 'amount'>,
  units: MeasuringUnits,
): Measure | null {
  const remaining = option?.stack.remaining;
  if (!amount || !remaining) return null;
  if (quantityIn(amount, remaining.unitId, units) !== null) return null;
  const { stack, held } = option;
  const whole = [
    { quantity: stack.heldQuantity, unitId: stack.unitId },
    ...(held ? [held] : []),
  ].find(({ unitId }) => unitId === amount.unitId);
  return whole
    ? shareOfMeasure(remaining, Math.min(1, amount.quantity / whole.quantity))
    : null;
}

/** How a person states what a line takes from its stack. */
export type AmountEntry =
  | { readonly by: 'amount'; readonly unitId: string }
  /** Shares of a package, or what is inside it once its size is known. */
  | { readonly by: 'share'; readonly insideUnitId: string | null };

export function amountEntryOf({
  needed,
  option,
  amount,
}: Pick<CookLine, 'needed' | 'option' | 'amount'>): AmountEntry | null {
  if (!option) return null;
  const { stack, held } = option;
  const measuredIn = needed && held ? needed.unitId : null;
  // A share picked before the size was known stays picked once it is.
  const standsInRecipeUnit = !amount || amount.unitId === needed?.unitId;
  if (measuredIn && standsInRecipeUnit) {
    return { by: 'amount', unitId: measuredIn };
  }
  return stack.unit?.type === 'COUNT'
    ? {
        by: 'share',
        insideUnitId: measuredIn ?? stack.remaining?.unitId ?? null,
      }
    : { by: 'amount', unitId: stack.unitId };
}

/** A part of a package a person can judge by eye. */
export type PackageShare = 'little' | 'quarter' | 'half' | 'all';

const PARTS: readonly (readonly [PackageShare, number])[] = [
  ['little', 0.1],
  ['quarter', 0.25],
  ['half', 0.5],
];

/**
 * The shares a cook can take of a stack counted in packages, in its own unit:
 * `all` is what the opened one has left, or a whole one with none opened.
 */
export function sharesOf({
  heldQuantity,
  fullPackages,
}: Pick<PantryItem, 'heldQuantity' | 'fullPackages'>): {
  share: PackageShare;
  quantity: number;
}[] {
  const opened = snapStock(heldQuantity - fullPackages);
  const all = opened > 0 ? opened : Math.min(1, heldQuantity);
  const parts = PARTS.filter(
    ([, quantity]) => quantity <= heldQuantity && quantity !== all,
  );
  return [
    ...parts.map(([share, quantity]) => ({ share, quantity })),
    { share: 'all', quantity: all },
  ];
}
