import { feedEngine } from '#apollo/feed/feedEngine';
import { heldRecipeLinesNow } from '#entities/recipe/recipeData';
import {
  heldMealPlan,
  heldPlanMeals,
} from '#features/mealPlan/offline/useRowMealPlans';
import {
  deriveShoppingListFromMealPlan,
  type PlannedMeal,
  type PantryHolding,
} from '#features/mealPlan/utils/deriveShoppingListFromMealPlan';
import type { NewListLine } from '#entities/shoppingList/domain/listLine';
import type { NewShoppingList } from '#entities/shoppingList/domain/shoppingList';
import { useAddShoppingRows } from '#features/shoppingList/hooks/useAddShoppingRows';
import { useCreateShoppingList } from '#features/shoppingList/hooks/useCreateShoppingList';
import { usePantryQuery } from '#features/pantry/hooks/usePantryQuery';
import { useSelectedPantryId } from '#store/useAppStore';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { toastService } from '#services/toastService';
import { Telemetry } from '#services/telemetry';
import { t as tGlobal, useTranslation } from '#i18n';
import { firstNonBlank } from '#domain/firstNonBlank';
import type { CollectionCoverage } from '#utils/connectionUtils';
import { MAX_RECIPE_INGREDIENTS } from '#domain/recipeIngredientsPaging';

/** A planned recipe as the derive reads it. */
interface PlannedRecipe {
  id: string;
  name: string;
  servings: number;
  ingredients: NonNullable<PlannedMeal['recipe']>['ingredients'];
  /** More lines than the derive takes: it would miss some. */
  overLimit: boolean;
}

/**
 * A recipe's lines as the device holds them: null where it removed the
 * recipe, undefined before the feed has read it.
 */
const plannedRecipe = (id: string): PlannedRecipe | null | undefined => {
  const recipe = heldRecipeLinesNow(id);
  if (!recipe) return recipe;
  return {
    id: recipe.id,
    name: recipe.name,
    servings: recipe.servings,
    ingredients: recipe.lines.map(line => ({
      id: line.id,
      name: line.name,
      quantity: line.quantity,
      isOptional: line.isOptional,
      unitId: line.unit?.id,
      itemId: line.item?.id,
    })),
    overLimit: recipe.lines.length > MAX_RECIPE_INGREDIENTS,
  };
};

/** What the caller may choose; the plan's meals come from its rows. */
export interface GenerateShoppingListOptions {
  checkPantry?: boolean;
  name?: string;
  shoppingListId?: string;
  /** The picked list's name, which the person is told the lines went to. */
  shoppingListName?: string;
}

/**
 * Builds the list from the plan's rows instead of asking the server to fan out,
 * so it works offline: a create carrying the lines and the plan, then batch
 * adds for any past its 50, every one queued and keyed by a client-minted id.
 */
export function useGenerateShoppingList(mealPlanId: string | null) {
  const { t } = useTranslation();
  const pantryId = useSelectedPantryId();

  // A pantry not held reads as "not checked", never an empty pantry.
  const pantry = usePantryQuery(pantryId ?? undefined);

  const { createShoppingList, loading: creating } = useCreateShoppingList(
    t('generateShoppingList.generateFailed'),
  );

  const { addLines, adding } = useAddShoppingRows();

  const apiUnavailable = useIsApiUnavailable();

  // A recipe planned a moment ago joins the planner's reach once the server
  // takes the plan: with the API up, the feed reads it before the derive asks.
  const readRecipes = async (ids: readonly string[]) => {
    if (!apiUnavailable && ids.some(id => plannedRecipe(id) === undefined)) {
      feedEngine.catchUp();
      await feedEngine.whenSettled();
    }
    return ids.map(plannedRecipe);
  };

  const generateShoppingList = async (
    options: GenerateShoppingListOptions = {},
  ) => {
    const plan = mealPlanId ? heldMealPlan(mealPlanId) : null;
    if (!mealPlanId || !plan) {
      toastService.error(t('mealPlan.needsThePlan'));
      return null;
    }
    const planMeals = heldPlanMeals(mealPlanId);
    const recipes = await readRecipes([
      ...new Set(planMeals.flatMap(meal => meal.recipe?.id ?? [])),
    ]);
    if (recipes.some(recipe => recipe === undefined)) {
      toastService.error(t('generateShoppingList.recipesNotHeld'));
      return null;
    }
    const overLimit = recipes.find(recipe => recipe?.overLimit);
    if (overLimit) {
      toastService.error(
        t('generateShoppingList.recipeOverLimit', {
          name: overLimit.name,
          count: MAX_RECIPE_INGREDIENTS,
        }),
      );
      return null;
    }
    const recipeOf = (id: string) =>
      recipes.find(recipe => recipe?.id === id) ?? null;

    // A recipe the device removed adds nothing.
    const meals: PlannedMeal[] = planMeals.map(meal => {
      const recipe = meal.recipe ? recipeOf(meal.recipe.id) : null;
      return {
        id: meal.id,
        servings: meal.servings,
        recipe: recipe
          ? {
              id: recipe.id,
              servings: recipe.servings,
              ingredients: recipe.ingredients,
            }
          : null,
      };
    });

    const pantryHeld: PantryHolding = {
      coverage: coverageOfPantry(pantry.state),
      rows: pantry.state.pantryItems.map(row => ({
        itemId: row.itemId,
        unitId: row.unit.id,
        quantity: row.quantity,
      })),
    };

    const { lines, skipped, pantryCheck } = deriveShoppingListFromMealPlan(
      meals,
      {
        mealPlanId,
        checkPantry: options.checkPantry ?? true,
        pantry: pantryHeld,
      },
    );

    if (lines.length === 0) {
      toastService.info(t('generateShoppingList.nothingToAdd'));
      return null;
    }

    const listName =
      firstNonBlank(options.name)?.trim() ?? defaultListName(plan.name);
    const listId = await addTo(
      options.shoppingListId,
      { name: listName, homeId: plan.homeId, mealPlanId },
      lines,
    );
    if (!listId) return null;

    report({
      list: options.shoppingListId
        ? { made: false, name: options.shoppingListName }
        : { made: true, name: listName },
      added: lines.length,
      skipped: skipped.length,
      pantryCheck,
      checkPantry: options.checkPantry,
    });
    Telemetry.trackEvent('shopping_list_generated_from_meal_plan', {
      meal_plan_id: mealPlanId,
      check_pantry: options.checkPantry ?? true,
      added_to_existing: !!options.shoppingListId,
      derived_lines: lines.length,
      skipped_sources: skipped.length,
    });
    return { shoppingListId: listId, lineCount: lines.length };
  };

  /**
   * The list the lines went to, or null once a refusal is presented. A new
   * list is made with its lines and names its plan, so one write does what a
   * create, an add and a link did; lines past what it carries follow as adds.
   */
  async function addTo(
    existingId: string | undefined,
    list: NewShoppingList,
    lines: readonly NewListLine[],
  ): Promise<string | null> {
    const fallback = t('generateShoppingList.generateFailed');
    if (existingId) {
      const refused = await addLines(existingId, lines, fallback);
      if (!refused) return existingId;
      toastService.error(refused.body);
      return null;
    }
    const created = await createShoppingList(list, lines);
    if (created.status === 'failed') {
      toastService.error(created.body);
      return null;
    }
    if (created.refusedLines) {
      toastService.error(created.refusedLines);
      return null;
    }
    return created.shoppingList.id;
  }

  return {
    generateShoppingList,
    loading: creating || adding,
  };
}

/** A held pantry is held whole. */
const coverageOfPantry = ({
  hasResult,
}: {
  hasResult: boolean;
}): CollectionCoverage => (hasResult ? 'complete' : 'none');

const defaultListName = (planName: string | null | undefined) =>
  tGlobal('generateShoppingList.defaultName', { name: planName ?? '' });

function report(outcome: {
  /** Made for the lines, or the one the person picked, named when known. */
  list: { made: true; name: string } | { made: false; name?: string };
  added: number;
  skipped: number;
  pantryCheck: CollectionCoverage;
  checkPantry: boolean | undefined;
}) {
  const { list, added: count } = outcome;
  toastService.success(
    list.made
      ? tGlobal('generateShoppingList.createdSuccess', {
          name: list.name,
          count,
          shared: '',
        })
      : list.name
      ? tGlobal('toasts.addedItemsToList', { count, listName: list.name })
      : tGlobal('toasts.addedItems', { count }),
  );
  if (outcome.skipped > 0) {
    toastService.info(
      tGlobal('generateShoppingList.someSkipped', { count: outcome.skipped }),
    );
  }
  if (!(outcome.checkPantry ?? true)) return;
  if (outcome.pantryCheck === 'none') {
    toastService.info(tGlobal('generateShoppingList.pantryNotChecked'));
  } else if (outcome.pantryCheck === 'partial') {
    toastService.info(tGlobal('generateShoppingList.pantryPartlyChecked'));
  }
}
