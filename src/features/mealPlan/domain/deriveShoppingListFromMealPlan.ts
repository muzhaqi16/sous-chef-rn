import type { Amount } from '#domain/measure';
import { foodNameKey } from '#domain/sameFood';
import type { PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import type {
  NewListLine,
  PlannedSource,
} from '#entities/shoppingList/domain/listLine';
import {
  quantityIn,
  sumOf,
  type MeasuringUnits,
} from '#entities/unit/domain/conversion';
import { buyableAmount } from './buyableAmount';
import type { HeldFood } from './heldFood';
import {
  isGoodOn,
  type IngredientCover,
  type PantryCover,
  type ServingStack,
} from './pantryCover';
import { plannedServings } from './plannedServings';
import {
  COVERED_WITHIN,
  distinct,
  heldFor,
  neededInAll,
  sharesTaken,
  whyListed,
  type Draw,
  type ServedNeed,
  type WhyListed,
} from './whyListed';

/** A meal still to cook, and for how many. */
export interface MealToShopFor {
  readonly id: string;
  readonly mealPlanId: string;
  readonly plannedOn: string;
  readonly servings: number;
  /** Null for a meal that names no recipe. */
  readonly recipeId: string | null;
}

/** A recipe's line as the device holds it. */
export interface PlannedIngredient {
  readonly id: string;
  readonly name: string;
  /** Null when the recipe states no amount ("salt, to taste"). */
  readonly needed: Amount | null;
  readonly isOptional: boolean;
  /** Null for a line the catalog does not know. */
  readonly itemId: string | null;
}

/** A planned recipe; one the device removed adds nothing. */
export interface PlannedRecipe {
  readonly id: string;
  /** How many its lines are written for; 0 when it does not say. */
  readonly servings: number;
  readonly ingredients: readonly PlannedIngredient[];
}

/** A food the meals need that a made list does not ask for. */
export interface LeftOffFood {
  readonly name: string;
  readonly itemId: string | null;
  readonly held: HeldFood;
  /** What the meals need in all; empty where their recipes state no amount. */
  readonly needed: readonly Amount[];
  /** The first planned meal that needs it. */
  readonly source: PlannedSource;
  /** Listed at first, and found at home by a check of the food in doubt. */
  readonly isConfirmed?: boolean;
}

/** A line as it was added for a food in doubt. */
export interface LineInDoubt {
  readonly id: string;
  /** What it was added with; null for a line of no amount. */
  readonly amount: Amount | null;
  /** What the meals still need, before it is rounded to what a shop sells. */
  readonly stillNeeded: Amount | null;
}

/** A stack that may be gone, its amounts in the unit the food is listed in. */
export interface StackInDoubt extends ServingStack {
  /** The part of it no other food took. */
  readonly freeShare: number;
}

/** A listed food whose row says some may be at home. */
export interface FoodInDoubt
  extends Pick<LeftOffFood, 'itemId' | 'name' | 'source'> {
  /** Two or more where its amounts do not convert. */
  readonly lines: readonly LineInDoubt[];
  /** Its rows' note, as written. */
  readonly note: string;
  /** What the meals took of the stock nobody doubts. */
  readonly sureDraws: readonly Draw[];
  readonly stacks: readonly StackInDoubt[];
  /** The first and the last day a meal needs it. */
  readonly neededFrom: string;
  readonly neededUntil: string;
}

export interface DerivedShoppingList {
  /** Each named in the ingredient's own wording, under an id minted for it. */
  readonly lines: readonly NewListLine[];
  /** The ingredients listed, by name; one in two units has two lines. */
  readonly toBuy: readonly string[];
  /** The ingredients the pantry covers for every meal. */
  readonly atHome: readonly LeftOffFood[];
  /**
   * Too little to buy on a guess: basics the pantry lists none of, and a few
   * spoons of food it holds by the bottle.
   */
  readonly toCheck: readonly LeftOffFood[];
  /** The listed foods some may be at home of, the soonest needed first. */
  readonly inDoubt: readonly FoodInDoubt[];
}

interface DeriveOptions {
  readonly recipes: ReadonlyMap<string, PlannedRecipe>;
  readonly units: MeasuringUnits;
  readonly coverOf: PantryCover;
  /** A name says which foods are one, as it does in the pantry `coverOf` looks in. */
  readonly byName: boolean;
  readonly today: string;
  /** The note on a line of a food the pantry holds some of. */
  readonly noteOf: (why: WhyListed) => string;
  readonly mintId: () => string;
}

/** A plan's meals as a list is made from them. */
interface PlanToShopFor {
  readonly id: string;
  /** How many a meal serves when it does not say. */
  readonly servings: number;
  readonly meals: readonly (Pick<
    PlannedMeal,
    'id' | 'plannedOn' | 'isCompleted' | 'servings'
  > & { readonly recipe: { readonly id: string } | null })[];
}

/**
 * The plans' meals from `today` on that nobody has cooked, first day first,
 * each for its own servings, else its plan's; of these, the ones in `only`.
 */
export const mealsToShopFor = (
  plans: readonly PlanToShopFor[],
  { today, only }: { today: string; only?: ReadonlySet<string> },
): MealToShopFor[] =>
  plans
    .flatMap(plan =>
      plan.meals
        .filter(
          meal =>
            !meal.isCompleted &&
            meal.plannedOn >= today &&
            (!only || only.has(meal.id)),
        )
        .map(meal => ({
          id: meal.id,
          mealPlanId: plan.id,
          plannedOn: meal.plannedOn,
          servings: plannedServings(meal, plan),
          recipeId: meal.recipe?.id ?? null,
        })),
    )
    .sort((a, b) =>
      a.plannedOn < b.plannedOn ? -1 : a.plannedOn > b.plannedOn ? 1 : 0,
    );

/** A line's amount for `servings`; as written when its recipe states none. */
const scaledNeed = (
  { needed }: PlannedIngredient,
  recipe: PlannedRecipe,
  servings: number,
): Amount | null => {
  // A legacy zero states nothing either.
  if (!needed || needed.quantity <= 0) return null;
  const scale = recipe.servings > 0 ? servings / recipe.servings : 1;
  return { ...needed, quantity: needed.quantity * scale };
};

/** A need as the pantry served it, and what that leaves to buy. */
interface TakenNeed extends ServedNeed {
  /** Null when the recipe states no amount. */
  readonly left: Amount | null;
}

/**
 * Takes a need from the stacks still good on `day` that nobody doubts, then
 * tries what is left on the doubted ones. `free` keeps the share of each stack
 * no earlier meal took, so one pack never covers two meals twice.
 */
export function takeFrom(
  { stacks }: Pick<IngredientCover, 'stacks'>,
  needed: Amount | null,
  day: string,
  free: Map<string, number>,
): TakenNeed {
  const good = stacks.filter(stack => isGoodOn(stack, day));
  const past = stacks.filter(
    stack =>
      !isGoodOn(stack, day) && (free.get(stack.id) ?? 1) > COVERED_WITHIN,
  );
  const sure = good.filter(({ isInDoubt }) => !isInDoubt);
  const doubted = good.filter(({ isInDoubt }) => isInDoubt);
  if (!needed) {
    return {
      needed,
      left: null,
      isCovered: sure.length > 0,
      isCoveredIfThere: doubted.length > 0,
      good,
      past,
      draws: [],
    };
  }

  const draws: ServedNeed['draws'][number][] = [];
  const drawFrom = (from: readonly ServingStack[], wanted: number): number => {
    let left = wanted;
    for (const stack of from) {
      if (!stack.available) continue;
      const freeShare = free.get(stack.id) ?? 1;
      const quantity = Math.min(left, stack.available * freeShare);
      if (quantity <= 0) continue;
      const share = quantity / stack.available;
      free.set(stack.id, freeShare - share);
      left -= quantity;
      draws.push({ stack, share, taken: { ...needed, quantity } });
    }
    return left;
  };
  const covers = (left: number) => left <= needed.quantity * COVERED_WITHIN;

  const left = drawFrom(sure, needed.quantity);
  const isCovered = covers(left);
  return {
    needed,
    left: { ...needed, quantity: left },
    isCovered,
    isCoveredIfThere: isCovered || covers(drawFrom(doubted, left)),
    good,
    past,
    draws,
  };
}

/** One item across the meals. */
interface PlannedItem {
  readonly name: string;
  readonly itemId: string | null;
  /** The first meal that needs it, and its day. */
  readonly source: PlannedSource;
  readonly neededFrom: string;
  neededUntil: string;
  readonly needs: ServedNeed[];
  /** What is to buy, each amount in a unit that does not convert to another's. */
  readonly amounts: { amount: Amount; source: PlannedSource }[];
  /** The first need that states no amount, when the pantry holds none. */
  unstated: PlannedSource | null;
  /** Some meal needs it and no stack good that day may serve it. */
  isLacking: boolean;
  isUnheldBasic: boolean;
}

/** Whether these stacks may serve what the sure amounts among them do not. */
const mayServe = (stacks: readonly ServingStack[]): boolean =>
  stacks.some(({ isInDoubt, available }) => isInDoubt || available === null);

const addAmount = (
  { amounts }: PlannedItem,
  amount: Amount,
  source: PlannedSource,
  units: MeasuringUnits,
): void => {
  for (const entry of amounts) {
    const sum = sumOf(entry.amount, amount, units);
    if (sum) {
      entry.amount = sum;
      return;
    }
  }
  amounts.push({ amount, source });
};

/** Whether a row's reason says some of the food may be at home. */
const maybeAtHome = (listed: WhyListed | null): boolean =>
  listed?.why === 'enoughIfThere' || listed?.why === 'tooLittleEvenIfThere';

/** The doubted stacks good for a meal that needs the food, in the unit it is listed in. */
const stacksInDoubt = (
  needs: readonly ServedNeed[],
  listedUnitId: string | undefined,
  free: ReadonlyMap<string, number>,
  units: MeasuringUnits,
): StackInDoubt[] => {
  const taken = sharesTaken(needs);
  return distinct(needs, ({ good }) =>
    good.filter(({ isInDoubt }) => isInDoubt),
  ).map(({ stack, neededUnitId }) => ({
    ...stack,
    available:
      stack.available === null || !neededUnitId || !listedUnitId
        ? null
        : quantityIn(
            { quantity: stack.available, unitId: neededUnitId },
            listedUnitId,
            units,
          ),
    freeShare: (free.get(stack.id) ?? 1) + (taken.get(stack.id) ?? 0),
  }));
};

/** What an ingredient is found by: its item, else its name; `byName`, either. */
const keysOf = (
  { itemId, name }: PlannedIngredient,
  byName: boolean,
): string[] => {
  const named = `name:${foodNameKey(name)}`;
  if (!itemId) return [named];
  return byName ? [itemId, named] : [itemId];
};

/**
 * The shopping list planned meals ask for, worked out on the device: what is
 * to buy in amounts a shop sells, what is at home, and the basics to check.
 * An item is one line unless its units do not convert; an optional ingredient
 * is left out.
 */
export function deriveShoppingListFromMealPlan(
  meals: readonly MealToShopFor[],
  options: DeriveOptions,
): DerivedShoppingList {
  const { recipes, units, coverOf, byName, today, noteOf, mintId } = options;
  const free = new Map<string, number>();
  const items = new Map<string, PlannedItem>();

  for (const meal of meals) {
    const recipe = meal.recipeId === null ? null : recipes.get(meal.recipeId);
    if (!recipe) continue;
    for (const ingredient of recipe.ingredients) {
      if (ingredient.isOptional) continue;
      const source: PlannedSource = {
        mealPlanId: meal.mealPlanId,
        mealPlanItemId: meal.id,
        recipeId: recipe.id,
        recipeIngredientId: ingredient.id,
      };
      const keys = keysOf(ingredient, byName);
      const [listed] = keys.flatMap(key => items.get(key) ?? []);
      const item = listed ?? {
        name: ingredient.name,
        itemId: ingredient.itemId,
        source,
        neededFrom: meal.plannedOn,
        neededUntil: meal.plannedOn,
        needs: [],
        amounts: [],
        unstated: null,
        isLacking: false,
        isUnheldBasic: false,
      };
      for (const key of keys) if (!items.has(key)) items.set(key, item);
      item.neededUntil = meal.plannedOn;

      const needed = scaledNeed(ingredient, recipe, meal.servings);
      const cover = coverOf({
        recipeId: recipe.id,
        servings: meal.servings,
        ingredientId: ingredient.id,
        name: ingredient.name,
        itemId: ingredient.itemId,
        needed,
      });
      const need = takeFrom(cover, needed, meal.plannedOn, free);
      item.needs.push(need);
      if (cover.isUnheldBasic) {
        item.isUnheldBasic = true;
        continue;
      }
      if (need.isCovered) continue;
      if (!mayServe(need.good)) item.isLacking = true;
      if (need.left) addAmount(item, need.left, source, units);
      else item.unstated ??= source;
    }
  }

  const lines: NewListLine[] = [];
  const toBuy: string[] = [];
  const atHome: LeftOffFood[] = [];
  const toCheck: LeftOffFood[] = [];
  const inDoubt: FoodInDoubt[] = [];
  for (const item of new Set(items.values())) {
    const { name, itemId, unstated, needs } = item;
    const sold = item.amounts.map(({ amount: stillNeeded, source }) => {
      const { unitId } = stillNeeded;
      const quantity = buyableAmount(
        stillNeeded.quantity,
        units.get(unitId) ?? null,
      );
      const amount = quantity === null ? null : { quantity, unitId };
      return { source, stillNeeded, amount };
    });
    const stated = sold.filter(({ amount }) => amount !== null);
    // With an amount listed, a few spoons or "to taste" of it add nothing.
    const [unmeasured] = [
      ...sold,
      ...(unstated
        ? [{ source: unstated, stillNeeded: null, amount: null }]
        : []),
    ];
    const isListed = stated.length > 0 || (!!unmeasured && item.isLacking);
    if (!isListed) {
      const isToCheck = !!unmeasured || item.isUnheldBasic;
      (isToCheck ? toCheck : atHome).push({
        name,
        itemId,
        held: heldFor(needs, units, { isToCheck }),
        needed: neededInAll(needs, units),
        source: item.source,
      });
      continue;
    }
    toBuy.push(name);
    const why = whyListed(needs, units, today);
    const note = why && noteOf(why);
    const listed = stated.length > 0 || !unmeasured ? stated : [unmeasured];
    const asked = listed.map(each => ({ id: mintId(), ...each }));
    for (const { id, amount, source } of asked) {
      lines.push({
        id,
        name,
        itemId,
        ...(note !== null && { notes: note }),
        ...amount,
        source,
      });
    }
    if (note === null || !maybeAtHome(why)) continue;
    const [first] = asked;
    inDoubt.push({
      name,
      itemId,
      source: item.source,
      lines: asked.map(({ id, amount, stillNeeded }) => ({
        id,
        amount,
        stillNeeded,
      })),
      note,
      sureDraws: needs.flatMap(({ draws }) =>
        draws.filter(({ stack }) => !stack.isInDoubt),
      ),
      stacks: stacksInDoubt(needs, first?.stillNeeded?.unitId, free, units),
      neededFrom: item.neededFrom,
      neededUntil: item.neededUntil,
    });
  }
  return { lines, toBuy, atHome, toCheck, inDoubt };
}

/** The lines that put a food left off a list on it after all. */
export const linesForLeftOff = (
  { name, itemId, needed, source }: LeftOffFood,
  { units, mintId }: Pick<DeriveOptions, 'units' | 'mintId'>,
): NewListLine[] => {
  const line = { name, itemId, source };
  const stated = needed.flatMap(({ quantity, unitId }) => {
    const sold = buyableAmount(quantity, units.get(unitId) ?? null);
    return sold === null ? [] : [{ unitId, quantity: sold }];
  });
  return stated.length > 0
    ? stated.map(amount => ({ id: mintId(), ...line, ...amount }))
    : [{ id: mintId(), ...line }];
};
