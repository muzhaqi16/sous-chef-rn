import type { Amount } from '#domain/measure';
import { foodNameKey } from '#domain/sameFood';
import type { PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import type {
  NewListLine,
  PlannedSource,
} from '#entities/shoppingList/domain/listLine';
import { buyableAmount } from '#entities/unit/domain/buyableAmount';
import { sumOf, type MeasuringUnits } from '#entities/unit/domain/conversion';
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
  heldFor,
  neededInAll,
  whyListed,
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
  /** Salt, oil and the like, which a cook is taken to have. */
  readonly isBasic: boolean;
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

/** What a planned meal needs of a food, and what the pantry has for it. */
export interface PlannedNeed {
  readonly source: PlannedSource;
  readonly plannedOn: string;
  /** Null when the recipe states no amount. */
  readonly needed: Amount | null;
  readonly cover: IngredientCover;
}

/** What a meal takes of a stack for another food. */
export interface TakenElsewhere
  extends Pick<PlannedNeed, 'plannedOn' | 'source'> {
  readonly stackId: string;
  readonly taken: Amount;
}

/** A line as it was added for a food in doubt. */
export interface LineInDoubt {
  readonly id: string;
  /** What it was added with; null for a line of no amount. */
  readonly amount: Amount | null;
}

/** A listed food whose row says some may be at home. */
export interface FoodInDoubt
  extends Pick<LeftOffFood, 'itemId' | 'name' | 'source'> {
  /** Two or more where its amounts do not convert. */
  readonly lines: readonly LineInDoubt[];
  /** Every note its rows were given: any other is a person's. */
  readonly notes: readonly string[];
  /** Its meals' needs, the first day first. */
  readonly needs: readonly PlannedNeed[];
  readonly takenElsewhere: readonly TakenElsewhere[];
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

/** Whether a meal is one from `today` on that nobody has cooked. */
export const isToCook = (
  { isCompleted, plannedOn }: Pick<PlannedMeal, 'isCompleted' | 'plannedOn'>,
  today: string,
): boolean => !isCompleted && plannedOn >= today;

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
        .filter(meal => isToCook(meal, today) && (!only || only.has(meal.id)))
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
interface TakenNeed extends PlannedNeed, ServedNeed {
  /** Null when the recipe states no amount. */
  readonly left: Amount | null;
}

/**
 * Takes a need from the stacks still good on its day that nobody doubts, then
 * tries what is left on the doubted ones. `free` keeps the share of each stack
 * no earlier meal took, so one pack never covers two meals twice.
 */
export function takeFrom(
  need: PlannedNeed,
  free: Map<string, number>,
): TakenNeed {
  const { cover, needed, plannedOn: day } = need;
  const { stacks } = cover;
  const good = stacks.filter(stack => isGoodOn(stack, day));
  const past = stacks.filter(
    stack =>
      !isGoodOn(stack, day) && (free.get(stack.id) ?? 1) > COVERED_WITHIN,
  );
  const sure = good.filter(({ isInDoubt }) => !isInDoubt);
  const doubted = good.filter(({ isInDoubt }) => isInDoubt);
  if (!needed) {
    return {
      ...need,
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
    ...need,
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
  /** The first meal that needs it. */
  readonly source: PlannedSource;
  readonly needs: TakenNeed[];
}

/** An amount to buy, and the first meal it is for. */
interface AmountToBuy {
  readonly source: PlannedSource;
  readonly amount: Amount | null;
}

/** Whether these stacks may serve what the sure amounts among them do not. */
const mayServe = (stacks: readonly ServingStack[]): boolean =>
  stacks.some(({ isInDoubt, available }) => isInDoubt || available === null);

/**
 * The lines a food's needs ask a shop for, one for each unit that does not
 * convert to another's; with none, whether the pantry is worth a look for it.
 */
export function leftToBuy(
  needs: readonly TakenNeed[],
  units: MeasuringUnits,
): { lines: readonly AmountToBuy[]; isToCheck: boolean } {
  const amounts: { amount: Amount; source: PlannedSource }[] = [];
  const unstated: AmountToBuy[] = [];
  let isLacking = false;
  for (const { cover, good, isCovered, left, source } of needs) {
    if (cover.isUnheldBasic || isCovered) continue;
    if (!mayServe(good)) isLacking = true;
    if (!left) {
      unstated.push({ source, amount: null });
      continue;
    }
    const joined = amounts.find(({ amount }) => sumOf(amount, left, units));
    const sum = joined && sumOf(joined.amount, left, units);
    if (sum) joined.amount = sum;
    else amounts.push({ amount: left, source });
  }
  const sold = amounts.map(({ amount: { quantity, unitId }, source }) => {
    const buyable = buyableAmount(quantity, units.get(unitId) ?? null);
    return {
      source,
      amount: buyable === null ? null : { quantity: buyable, unitId },
    };
  });
  // With an amount listed, a few spoons or "to taste" of it add nothing.
  const stated = sold.filter(({ amount }) => amount !== null);
  if (stated.length > 0) return { lines: stated, isToCheck: false };
  const [unmeasured] = [...sold, ...unstated];
  if (unmeasured && isLacking) return { lines: [unmeasured], isToCheck: false };
  const isUnheldBasic = needs.some(({ cover }) => cover.isUnheldBasic);
  return { lines: [], isToCheck: !!unmeasured || isUnheldBasic };
}

/** Whether a row's reason says some of the food may be at home. */
const maybeAtHome = (listed: WhyListed | null): boolean =>
  listed?.why === 'enoughIfThere' || listed?.why === 'tooLittleEvenIfThere';

/** The stacks a check asks about: those doubted that a meal could still use. */
export const stacksToCheck = ({
  needs,
}: Pick<FoodInDoubt, 'needs'>): ReadonlySet<string> =>
  new Set(
    needs.flatMap(({ cover, plannedOn }) =>
      cover.stacks.flatMap(stack =>
        stack.isInDoubt && isGoodOn(stack, plannedOn) ? [stack.id] : [],
      ),
    ),
  );

/** What the meals of `others` take of the stacks `needs` may be served from. */
const takenBy = (
  others: readonly PlannedItem[],
  needs: readonly PlannedNeed[],
): TakenElsewhere[] => {
  const ids = new Set(
    needs.flatMap(({ cover }) => cover.stacks.map(({ id }) => id)),
  );
  return others.flatMap(other =>
    other.needs.flatMap(({ draws, plannedOn, source }) =>
      draws.flatMap(({ share, stack: { held, id } }) =>
        ids.has(id)
          ? [
              {
                source,
                plannedOn,
                stackId: id,
                taken: { ...held, quantity: held.quantity * share },
              },
            ]
          : [],
      ),
    ),
  );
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
        needs: [],
      };
      for (const key of keys) if (!items.has(key)) items.set(key, item);

      const needed = scaledNeed(ingredient, recipe, meal.servings);
      const cover = coverOf({
        recipeId: recipe.id,
        servings: meal.servings,
        ingredientId: ingredient.id,
        name: ingredient.name,
        itemId: ingredient.itemId,
        isBasic: ingredient.isBasic,
        needed,
      });
      const { plannedOn } = meal;
      item.needs.push(takeFrom({ source, plannedOn, needed, cover }, free));
    }
  }

  const lines: NewListLine[] = [];
  const toBuy: string[] = [];
  const atHome: LeftOffFood[] = [];
  const toCheck: LeftOffFood[] = [];
  const inDoubt: FoodInDoubt[] = [];
  const foods = [...new Set(items.values())];
  for (const item of foods) {
    const { name, itemId, needs } = item;
    const { lines: listed, isToCheck } = leftToBuy(needs, units);
    if (listed.length === 0) {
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
    inDoubt.push({
      name,
      itemId,
      source: item.source,
      lines: asked.map(({ id, amount }) => ({ id, amount })),
      notes: [note],
      needs: needs.map(({ source, plannedOn, needed, cover }) => ({
        source,
        plannedOn,
        needed,
        cover,
      })),
      takenElsewhere: takenBy(
        foods.filter(other => other !== item),
        needs,
      ),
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
