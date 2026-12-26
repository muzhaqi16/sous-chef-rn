import { isStillUsable, readExpiry } from '#domain/expiry';
import type { Amount } from '#domain/measure';
import { foodNameKey } from '#domain/sameFood';
import type { PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import type {
  NewListLine,
  PlannedSource,
} from '#entities/shoppingList/domain/listLine';
import { sumOf, type MeasuringUnits } from '#entities/unit/domain/conversion';
import { buyableAmount } from './buyableAmount';
import type { IngredientCover, PantryCover, ServingStack } from './pantryCover';
import { plannedServings } from './plannedServings';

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

export interface DerivedShoppingList {
  /** Each named in the ingredient's own wording, under an id minted for it. */
  readonly lines: readonly NewListLine[];
  /** The ingredients listed, by name; one in two units has two lines. */
  readonly toBuy: readonly string[];
  /** The ingredients the pantry covers for every meal, by name. */
  readonly atHome: readonly string[];
  /**
   * Too little to buy on a guess, by name: basics the pantry lists none of, and
   * a few spoons of food it holds by the bottle.
   */
  readonly toCheck: readonly string[];
}

/**
 * Why stock that serves a need covers none of it: its amount does not compare
 * with the need, or the server doubts it is still there.
 */
type UnsureStock = 'uncompared' | 'doubted';

interface DeriveOptions {
  readonly recipes: ReadonlyMap<string, PlannedRecipe>;
  readonly units: MeasuringUnits;
  readonly coverOf: PantryCover;
  /** A name says which foods are one, as it does in the pantry `coverOf` looks in. */
  readonly byName: boolean;
  /** The note on a line the pantry may already cover, by why it is not sure. */
  readonly notes: Readonly<Record<UnsureStock, string>>;
  readonly mintId: () => string;
}

/** What is left of a need below this share of it is float noise, not food. */
const COVERED_WITHIN = 1e-6;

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

/** What the pantry leaves to buy for one need. */
interface LeftToBuy {
  /** None of it: the stacks cover the need. */
  readonly isCovered: boolean;
  /** Null when the recipe states no amount. */
  readonly amount: Amount | null;
  /** Why the pantry may hold some of it all the same; null when it does not. */
  readonly unsure: UnsureStock | null;
}

/** Why these stacks may still hold some: one surely held outweighs one doubted. */
const unsureOf = (stacks: readonly ServingStack[]): UnsureStock | null => {
  if (stacks.some(stack => !stack.isInDoubt && stack.available === null)) {
    return 'uncompared';
  }
  return stacks.some(({ isInDoubt }) => isInDoubt) ? 'doubted' : null;
};

/**
 * Takes a need from the stacks still good on `day` that nobody doubts. `free`
 * keeps the share of each stack no earlier meal took, so one pack never covers
 * two meals twice.
 */
function takeFrom(
  { stacks }: IngredientCover,
  needed: Amount | null,
  day: string,
  free: Map<string, number>,
): LeftToBuy {
  const good = stacks.filter(({ expiresOn, expiryKind, isKeptFrozen }) =>
    isStillUsable(readExpiry(expiresOn, expiryKind, day, isKeptFrozen)),
  );
  const sure = good.filter(({ isInDoubt }) => !isInDoubt);
  const unsure = unsureOf(good);
  if (!needed) return { isCovered: sure.length > 0, amount: null, unsure };
  let left = needed.quantity;
  for (const { id, available } of sure) {
    if (available === null) continue;
    const share = free.get(id) ?? 1;
    const used = Math.min(left, available * share);
    free.set(id, share - used / available);
    left -= used;
  }
  return {
    isCovered: left <= needed.quantity * COVERED_WITHIN,
    amount: { ...needed, quantity: left },
    unsure,
  };
}

/** One item across the meals. */
interface PlannedItem {
  readonly name: string;
  readonly itemId: string | null;
  /** What is to buy, each amount in a unit that does not convert to another's. */
  readonly amounts: { amount: Amount; source: PlannedSource }[];
  /** The first need that states no amount, when the pantry holds none. */
  unstated: PlannedSource | null;
  unsure: UnsureStock | null;
  /** Some meal needs it and no stack good that day may serve it. */
  isLacking: boolean;
  isUnheldBasic: boolean;
}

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
  const { recipes, units, coverOf, byName, mintId } = options;
  const free = new Map<string, number>();
  const items = new Map<string, PlannedItem>();

  for (const meal of meals) {
    const recipe = meal.recipeId === null ? null : recipes.get(meal.recipeId);
    if (!recipe) continue;
    for (const ingredient of recipe.ingredients) {
      if (ingredient.isOptional) continue;
      const keys = keysOf(ingredient, byName);
      const [listed] = keys.flatMap(key => items.get(key) ?? []);
      const item = listed ?? {
        name: ingredient.name,
        itemId: ingredient.itemId,
        amounts: [],
        unstated: null,
        unsure: null,
        isLacking: false,
        isUnheldBasic: false,
      };
      for (const key of keys) if (!items.has(key)) items.set(key, item);

      const needed = scaledNeed(ingredient, recipe, meal.servings);
      const cover = coverOf({
        recipeId: recipe.id,
        servings: meal.servings,
        ingredientId: ingredient.id,
        name: ingredient.name,
        itemId: ingredient.itemId,
        needed,
      });
      if (cover.isUnheldBasic) {
        item.isUnheldBasic = true;
        continue;
      }
      const left = takeFrom(cover, needed, meal.plannedOn, free);
      if (left.isCovered) continue;
      const source: PlannedSource = {
        mealPlanId: meal.mealPlanId,
        mealPlanItemId: meal.id,
        recipeId: recipe.id,
        recipeIngredientId: ingredient.id,
      };
      if (!left.unsure) item.isLacking = true;
      else if (item.unsure !== 'uncompared') item.unsure = left.unsure;
      if (left.amount) addAmount(item, left.amount, source, units);
      else item.unstated ??= source;
    }
  }

  const lines: NewListLine[] = [];
  const toBuy: string[] = [];
  const atHome: string[] = [];
  const toCheck: string[] = [];
  for (const item of new Set(items.values())) {
    const { name, itemId, unstated } = item;
    const sold = item.amounts.map(({ amount, source }) => ({
      unitId: amount.unitId,
      quantity: buyableAmount(
        amount.quantity,
        units.get(amount.unitId) ?? null,
      ),
      source,
    }));
    const stated = sold.filter(({ quantity }) => quantity !== null);
    // With an amount listed, a few spoons or "to taste" of it add nothing.
    const [unmeasured] = [
      ...sold.map(({ source }) => source),
      ...(unstated ? [unstated] : []),
    ];
    const line = {
      name,
      itemId,
      ...(item.unsure && { notes: options.notes[item.unsure] }),
    };
    if (stated.length > 0) {
      toBuy.push(name);
      for (const amount of stated) {
        lines.push({ id: mintId(), ...line, ...amount });
      }
    } else if (unmeasured && item.isLacking) {
      toBuy.push(name);
      lines.push({ id: mintId(), ...line, source: unmeasured });
    } else if (unmeasured || item.isUnheldBasic) {
      toCheck.push(name);
    } else {
      atHome.push(name);
    }
  }
  return { lines, toBuy, atHome, toCheck };
}
