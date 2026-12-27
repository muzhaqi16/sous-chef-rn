import type { Amount, Measure } from '#domain/measure';
import { nameKey } from '#domain/nameKey';
import { foodNameKey } from '#domain/sameFood';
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
  /** Set where the amount is an estimate: the recipe's, which it stands for. */
  readonly estimateFor?: Amount;
  /** The swap it is a part of, drawn in place of the line. */
  readonly substituteId?: string;
  /** Set where the person picked another food than the pantry proposed. */
  readonly reach?: ChoiceReach;
}

/** Whom a food picked for a line serves it for: this cook, or the household from now on. */
export type ChoiceReach = 'cook' | 'household';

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
  /** About what the line takes of it, by the server, where `held` can't be told. */
  readonly estimated: Amount | null;
  /** It serves the line only because the household chose its food before. */
  readonly isChosen: boolean;
}

/** How the pantry serves one of a recipe's lines. */
export interface LineMatch {
  readonly ingredientId: string;
  /**
   * Its food, which every brand and pack size of it shares where the server
   * says; null for a line matched to none.
   */
  readonly foodId: string | null;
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
  /** Null once they said the pantry has none of it. */
  readonly stackId?: string | null;
  /** False for a food picked for this cook alone. */
  readonly isRemembered?: boolean;
  /** Null once they cleared it: the line then takes nothing. */
  readonly amount?: Amount | null;
  readonly isIncluded?: boolean;
  readonly substituteId?: string | null;
}

/** One thing the person sets on a line. */
export type LineChange =
  | { readonly stackId: string | null }
  | { readonly isRemembered: boolean }
  /** Undefined takes the choice back: the line follows the pantry again. */
  | { readonly amount: Amount | null | undefined }
  | { readonly isIncluded: boolean }
  | { readonly substituteId: string | null };

/** A stack a line can be drawn from, as the pantry holds it now. */
export interface StackOption
  extends Pick<LineStack, 'held' | 'estimated' | 'isChosen'> {
  readonly stack: PantryItem;
}

/**
 * Where the sheet shows a line: a question to look at, one that takes its
 * amount, or one a cook leaves alone unless asked.
 */
export type LinePlace = 'look' | 'ready' | 'aside';

/** A line of the cook sheet: the pantry's proposal with the person's choice on it. */
export interface CookLine {
  readonly ingredient: RecipeIngredient;
  readonly foodId: string | null;
  readonly needed: Amount | null;
  /** By the pantry's proposal alone, so a line stays put while it is edited. */
  readonly place: LinePlace;
  readonly options: readonly StackOption[];
  readonly option: StackOption | null;
  /**
   * How far a food picked in place of the proposal reaches; null where none
   * was, or the line takes nothing: a cook sends the pick with its draw alone.
   */
  readonly reach: ChoiceReach | null;
  /** They said the pantry has none of it. */
  readonly isNone: boolean;
  /** What it takes from `option`; null while nobody can say. */
  readonly amount: Amount | null;
  /** `amount` is the server's estimate, which the person has not replaced. */
  readonly isEstimated: boolean;
  readonly isIncluded: boolean;
  readonly substitutes: readonly CookSubstitute[];
  /** The swap picked: its parts are drawn and the ingredient is not. */
  readonly substitute: CookSubstitute | null;
  /** The cook differs from the pantry's proposal by what the person set. */
  readonly isChanged: boolean;
}

/**
 * The stack a cook draws first: the first, in draw order, known to hold some,
 * else the first with an estimate, else the first whose amount can't be
 * compared, else the first.
 */
export const firstDrawn = <S extends Pick<LineStack, 'held' | 'estimated'>>(
  stacks: readonly S[],
): S | null =>
  stacks.find(({ held }) => held !== null && held.quantity > 0) ??
  stacks.find(({ estimated }) => estimated !== null) ??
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
        // Only the server knows what similar foods weigh.
        estimated: null,
        isChosen: false,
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
      foodId: item?.id ?? null,
      needed,
      stacks: serving,
      // `held` is already what the lines before it left.
      isCovered: true,
      // Only the server knows which foods are basics.
      isUntrackedBasic: false,
    };
  });
}

/** A line read for other servings, at `ratio` times them: the stock is as read. */
export function atServings(match: LineMatch, ratio: number): LineMatch {
  if (ratio === 1) return match;
  const scaled = (amount: Amount | null) =>
    amount && { ...amount, quantity: snapStock(amount.quantity * ratio) };
  return {
    ...match,
    needed: scaled(match.needed),
    stacks: match.stacks.map(stack => ({
      ...stack,
      estimated: scaled(stack.estimated),
    })),
  };
}

/** An estimate in the two figures it is good for: about 15 g, not 14.787. */
export const inTwoFigures = (quantity: number): number =>
  Number(quantity.toPrecision(2));

/** An estimate as a cook takes it: all that is left, never a sliver short of it. */
const estimateOn = (
  { quantity, unitId }: Amount,
  stack: Pick<PantryItem, 'heldQuantity' | 'unitId'>,
): Amount => {
  const left = stack.unitId === unitId ? stack.heldQuantity : Infinity;
  return {
    quantity: quantity >= left ? left : Math.min(inTwoFigures(quantity), left),
    unitId,
  };
};

/** The stacks a line can be drawn from: an empty one would only fail the cook. */
export const stackOptionsOf = (
  { stacks }: Pick<LineMatch, 'stacks'>,
  stackOf: (id: string) => PantryItem | undefined,
): StackOption[] =>
  stacks.flatMap(({ id, held, estimated, isChosen }) => {
    const stack = stackOf(id);
    const holdsSome = held === null || held.quantity > 0;
    return stack && stack.heldQuantity > 0 && holdsSome
      ? [
          {
            stack,
            held,
            estimated: estimated && estimateOn(estimated, stack),
            isChosen,
          },
        ]
      : [];
  });

/**
 * A stack picked by hand for a line the pantry did not propose it for: what it
 * holds in the line's unit is read from what its packages record.
 */
export function pickedOption(
  stack: PantryItem | undefined,
  needed: Amount | null,
  units: MeasuringUnits,
): StackOption | null {
  if (!stack || stack.heldQuantity <= 0) return null;
  const unitId = needed?.unitId ?? stack.unitId;
  const quantity = stackHeldIn(stack, unitId, units);
  return {
    stack,
    held: quantity === null ? null : { quantity, unitId },
    estimated: null,
    isChosen: false,
  };
}

/** Where a line shows, by the stack the pantry proposes for it. */
export function placeOf(
  { needed, isUntrackedBasic }: Pick<LineMatch, 'needed' | 'isUntrackedBasic'>,
  { isOptional }: Pick<RecipeIngredient, 'isOptional'>,
  proposed: Pick<StackOption, 'held' | 'estimated'> | null,
): LinePlace {
  if (isOptional || needed === null || isUntrackedBasic) return 'aside';
  return proposed?.held || proposed?.estimated ? 'ready' : 'look';
}

/** What a cook does with a line, figure by figure. */
const takeOf = ({
  option,
  isNone,
  amount,
  isEstimated,
  isIncluded,
  substitute,
  reach,
}: ChosenLine) => [
  option?.stack.id,
  isNone,
  amount?.quantity,
  amount?.unitId,
  isEstimated,
  isIncluded,
  substitute?.id,
  reach,
];

/**
 * A line as the sheet shows it, on the stacks the pantry holds now: `matched`
 * serve it, and `picked` is the one the person's `choice` names beside them.
 */
export function cookLineOf(
  match: LineMatch,
  ingredient: RecipeIngredient,
  matched: readonly StackOption[],
  substitutes: readonly CookSubstitute[],
  choice: LineChoice = {},
  picked: StackOption | null = null,
): CookLine {
  const chosenBy = (made: LineChoice, beside: StackOption | null) =>
    chosenLine(match, ingredient, matched, substitutes, made, beside);
  const line = chosenBy(choice, picked);
  const proposed = takeOf(chosenBy({}, null));
  return {
    ...line,
    isChanged: takeOf(line).some((figure, at) => figure !== proposed[at]),
  };
}

type ChosenLine = Omit<CookLine, 'isChanged'>;

function chosenLine(
  match: LineMatch,
  ingredient: RecipeIngredient,
  matched: readonly StackOption[],
  substitutes: readonly CookSubstitute[],
  choice: LineChoice,
  picked: StackOption | null,
): ChosenLine {
  const { needed } = match;
  const proposed = firstDrawn(matched);
  const options =
    picked && !matched.some(({ stack }) => stack.id === picked.stack.id)
      ? [...matched, picked]
      : matched;
  const named = options.find(({ stack }) => stack.id === choice.stackId);
  const isNone = choice.stackId === null;
  const option = isNone ? null : named ?? proposed;
  const substitute =
    substitutes.find(({ id }) => id === choice.substituteId) ?? null;
  // An amount in the recipe's unit stands only on a stack that unit can measure.
  const measures = (amount: Amount | null) =>
    amount !== null && (amount.unitId !== needed?.unitId || !!option?.held);
  const estimated = option?.held ? null : option?.estimated ?? null;
  const isEstimated = choice.amount === undefined && estimated !== null;
  const stated =
    choice.amount === undefined ? estimated ?? needed : choice.amount;
  const line: ChosenLine = {
    ingredient,
    foodId: match.foodId,
    needed,
    place: placeOf(match, ingredient, proposed),
    options,
    option,
    // Another package of the food proposed is no other food.
    reach:
      named && named.stack.itemId !== proposed?.stack.itemId
        ? choice.isRemembered === false
          ? 'cook'
          : 'household'
        : null,
    isNone,
    amount: measures(stated) ? stated : null,
    isEstimated,
    // An amount set takes the line in, and taken back leaves it as proposed.
    isIncluded:
      substitute !== null ||
      (choice.isIncluded ??
        (choice.amount !== undefined ||
          (needed !== null && !ingredient.isOptional && option !== null))),
    substitutes,
    substitute,
  };
  return drawsOf(line).some(({ reach }) => reach)
    ? line
    : { ...line, reach: null };
}

/** `choice` with the person's `change` on a line that needs `needed`. */
export function withChange(
  choice: LineChoice,
  change: LineChange,
  needed: Amount | null,
): LineChoice {
  if ('substituteId' in change || 'isRemembered' in change) {
    return { ...choice, ...change };
  }
  if ('isIncluded' in change) {
    return { ...choice, ...change, substituteId: null };
  }
  if ('amount' in change) {
    // Switched on by the person it stays on; switched off, the amount decides.
    const isIncluded = choice.isIncluded ? true : undefined;
    return { ...choice, ...change, isIncluded, substituteId: null };
  }
  if (change.stackId === null) {
    return { ...change, isIncluded: false, substituteId: null };
  }
  // A quarter of the jar left behind says nothing about the bag picked; whether
  // to remember what is picked is the line's.
  const { amount, isRemembered: remembers } = choice;
  const carries = amount && amount.unitId === needed?.unitId;
  return {
    ...(carries && { amount }),
    ...(remembers !== undefined && { isRemembered: remembers }),
    ...change,
    isIncluded: true,
    substituteId: null,
  };
}

/** What a line takes from the pantry: nothing until its stack and amount are known. */
export function drawsOf({
  ingredient,
  needed,
  option,
  amount,
  isEstimated,
  isIncluded,
  substitute,
  reach,
}: ChosenLine): CookUsage[] {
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
      ...(isEstimated && needed && { estimateFor: needed }),
      ...(reach && { reach }),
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
  (line.option ? line.isIncluded && !line.option.held : !line.isNone);

const isRemembered = ({ options }: Pick<CookLine, 'options'>): boolean =>
  options.some(({ isChosen }) => isChosen);

/**
 * Whether a line can be told that the pantry has none of it. Where the pantry
 * matched it, leaving it out of the cook says so, unless a choice is dropped.
 */
export const canHaveNone = (line: CookLine): boolean =>
  line.isNone ||
  isRemembered(line) ||
  (line.place === 'look' && line.option !== null);

/** Lines a household's choice covers together: those of one food. */
const choiceKey = ({
  foodId,
  ingredient: { name },
}: Pick<CookLine, 'foodId' | 'ingredient'>): string =>
  foodId ?? foodNameKey(name);

/**
 * The lines with one food remembered for each ingredient, the first picked: a
 * cook that names two for one is refused.
 */
export function rememberedOnce(lines: readonly CookLine[]): CookLine[] {
  const remembered = new Map<string, string>();
  return lines.map(line => {
    const picked = line.option?.stack.itemId;
    if (line.reach !== 'household' || !picked) return line;
    const key = choiceKey(line);
    const first = remembered.get(key) ?? picked;
    remembered.set(key, first);
    return first === picked ? line : { ...line, reach: 'cook' };
  });
}

/**
 * The lines of its food remembering another one, which give way once the
 * person has `line` remember its own.
 */
export const givingWayTo = (
  line: CookLine,
  lines: readonly CookLine[],
): string[] =>
  lines.flatMap(other =>
    other.reach === 'household' &&
    choiceKey(other) === choiceKey(line) &&
    other.option?.stack.itemId !== line.option?.stack.itemId
      ? [other.ingredient.id]
      : [],
  );

/**
 * The ingredients whose remembered food the pantry is said to have none of:
 * dropping it drops it for every line of that food, so one still taking it, or
 * remembered anew, keeps it.
 */
export function droppedChoices(lines: readonly CookLine[]): string[] {
  const kept = new Set(
    lines
      .filter(({ reach, option }) => reach === 'household' || option?.isChosen)
      .map(choiceKey),
  );
  return lines.flatMap(line =>
    line.isNone && isRemembered(line) && !kept.has(choiceKey(line))
      ? [line.ingredient.id]
      : [],
  );
}

/**
 * The pantry's stacks for a line to pick from, the likeliest first: those the
 * pantry matched, those sharing a word with the ingredient, then the rest, each
 * by name. One used up is not offered.
 */
export function stacksToPick<
  S extends Pick<PantryItem, 'id' | 'name' | 'heldQuantity'>,
>(
  stacks: readonly S[],
  {
    ingredient,
    options,
  }: {
    readonly ingredient: Pick<RecipeIngredient, 'name'>;
    readonly options: readonly { readonly stack: Pick<PantryItem, 'id'> }[];
  },
): S[] {
  const matched = new Set(options.map(({ stack }) => stack.id));
  const asked = wordsOf(ingredient.name);
  const rankOf = ({ id, name }: S) => {
    if (matched.has(id)) return 0;
    const isAlike = wordsOf(name).some(word =>
      asked.some(other => word.startsWith(other) || other.startsWith(word)),
    );
    return isAlike ? 1 : 2;
  };
  return stacks
    .filter(({ heldQuantity }) => heldQuantity > 0)
    .map(stack => ({ stack, rank: rankOf(stack) }))
    .sort((a, b) => a.rank - b.rank || a.stack.name.localeCompare(b.stack.name))
    .map(({ stack }) => stack);
}

/** A name's words, "of" and shorter left out: they say nothing of a food. */
const wordsOf = (name: string): string[] =>
  name
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .map(nameKey)
    .filter(word => word.length > 2);

/**
 * What is left of a line's stack where the line takes all of it: it asks for
 * more, or its estimate comes to all of it. Null where some stays.
 */
export function allLeftTaken({
  option,
  amount,
  isEstimated,
}: Pick<CookLine, 'option' | 'amount' | 'isEstimated'>): Amount | null {
  if (!option || !amount) return null;
  const { stack, held } = option;
  const left = held ?? { quantity: stack.heldQuantity, unitId: stack.unitId };
  if (left.unitId !== amount.unitId) return null;
  const isAll = isEstimated
    ? left.quantity <= amount.quantity
    : left.quantity < amount.quantity;
  return isAll ? left : null;
}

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
  | {
      /** Shares of a package, or an amount in `unitId` where one can be told. */
      readonly by: 'share';
      /** What is inside a package once its size is known, else its count. */
      readonly unitId: string | null;
      readonly isSizeKnown: boolean;
    };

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
  if (stack.unit?.type !== 'COUNT') {
    return { by: 'amount', unitId: stack.unitId };
  }
  const insideUnitId = measuredIn ?? stack.remaining?.unitId;
  if (insideUnitId) {
    return { by: 'share', unitId: insideUnitId, isSizeKnown: true };
  }
  // The shares stop at one package, so more of several is stated as a count.
  const isSeveral = stack.heldQuantity > 1;
  return {
    by: 'share',
    unitId: isSeveral ? stack.unitId : null,
    isSizeKnown: false,
  };
}

/**
 * A part of a package a person can judge by eye. `all` is all the stack holds;
 * with more than that, `opened` is what the opened one has left and `one` a
 * whole one.
 */
export type PackageShare =
  | 'little'
  | 'quarter'
  | 'half'
  | 'one'
  | 'opened'
  | 'all';

const PARTS: readonly (readonly [PackageShare, number])[] = [
  ['little', 0.1],
  ['quarter', 0.25],
  ['half', 0.5],
];

/** The shares a cook can take of a stack counted in packages, in its own unit. */
export function sharesOf({
  heldQuantity,
  fullPackages,
}: Pick<PantryItem, 'heldQuantity' | 'fullPackages'>): {
  share: PackageShare;
  quantity: number;
}[] {
  const opened = snapStock(heldQuantity - fullPackages);
  const most: { share: PackageShare; quantity: number } =
    opened > 0
      ? { share: fullPackages > 0 ? 'opened' : 'all', quantity: opened }
      : heldQuantity > 1
      ? { share: 'one', quantity: 1 }
      : { share: 'all', quantity: heldQuantity };
  const parts = PARTS.filter(
    ([, quantity]) => quantity <= heldQuantity && quantity !== most.quantity,
  );
  return [...parts.map(([share, quantity]) => ({ share, quantity })), most];
}
