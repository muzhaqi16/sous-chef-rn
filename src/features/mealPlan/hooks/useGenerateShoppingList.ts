import { useApolloClient } from '@apollo/client/react';
import {
  GenerateShoppingListRecipeDocument,
  UseGenerateShoppingList_RecipeFragmentDoc,
  type UseGenerateShoppingList_RecipeFragment,
} from '#features/mealPlan/hooks/useGenerateShoppingList.generated';
import { rowFirstNow } from '#entities/recipe/heldRecipes';
import type {
  RecipeIngredientRow,
  RecipeRow,
} from '#entities/recipe/recipeRows.generated';
import {
  heldMealPlan,
  heldPlanMeals,
} from '#features/mealPlan/offline/useRowMealPlans';
import {
  deriveShoppingListFromMealPlan,
  type PlannedMeal,
  type PantryHolding,
} from '#features/mealPlan/utils/deriveShoppingListFromMealPlan';
import { useAddShoppingRows } from '#features/shoppingList/hooks/useAddShoppingRows';
import { createLocalShoppingListItem } from '#entities/shoppingList/items';
import {
  useCreateShoppingList,
  type StartingLines,
} from '#features/shoppingList/hooks/useCreateShoppingList';
import type {
  BatchAddShoppingListItemInput,
  CreateShoppingListInput,
} from '#graphql/generated/schemaTypes';
import { usePantryQuery } from '#features/pantry/hooks/usePantryQuery';
import { useSelectedPantryId } from '#store/useAppStore';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { toastService } from '#services/toastService';
import { Telemetry } from '#services/telemetry';
import { t as tGlobal, useTranslation } from '#i18n';
import { firstNonBlank } from '#utils/firstNonBlank';
import type { CollectionCoverage } from '#utils/connectionUtils';
import {
  MAX_RECIPE_INGREDIENTS,
  RECIPE_INGREDIENTS_PAGE_SIZE,
} from '#domain/recipeIngredientsPaging';

/** A planned recipe as the derive reads it. */
interface PlannedRecipe {
  id: string;
  name: string;
  servings: number;
  ingredients: NonNullable<PlannedMeal['recipe']>['ingredients'];
  /** More lines than one read holds: the derive would miss some. */
  overLimit: boolean;
  /** Every line names its item, or the device holds the recipe's own rows. */
  linked: boolean;
}

const plannedFromRows = (
  recipe: RecipeRow,
  lines: readonly RecipeIngredientRow[],
): PlannedRecipe => ({
  id: recipe.id,
  name: recipe.name,
  servings: recipe.servings,
  ingredients: lines.map(line => ({
    id: line.id,
    name: line.name,
    quantity: line.quantity,
    isOptional: line.isOptional,
    unitId: line.unit?.id,
    itemId: line.item?.id,
  })),
  overLimit: lines.length > MAX_RECIPE_INGREDIENTS,
  // A held recipe's links arrive with its scope's next pull.
  linked: true,
});

const plannedFromAnswer = (
  recipe: UseGenerateShoppingList_RecipeFragment,
): PlannedRecipe => {
  const { edges, pageInfo } = recipe.ingredientsConnection;
  return {
    id: recipe.id,
    name: recipe.name,
    servings: recipe.servings,
    ingredients: edges.map(({ node }) => ({
      id: node.id,
      name: node.name,
      quantity: node.quantity,
      isOptional: node.isOptional,
      unitId: node.unit?.id,
      itemId: node.item?.id,
    })),
    overLimit: pageInfo.hasNextPage,
    linked: edges.every(({ node }) => !!node.item),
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
  const client = useApolloClient();
  const pantryId = useSelectedPantryId();

  // A pantry not held reads as "not checked", never an empty pantry.
  const pantry = usePantryQuery(pantryId ?? undefined);

  const { createShoppingList, loading: creating } = useCreateShoppingList(
    t('generateShoppingList.generateFailed'),
  );

  const { addRows, adding } = useAddShoppingRows();

  const apiUnavailable = useIsApiUnavailable();

  /**
   * A recipe's lines as the device has them: its rows where it holds them,
   * else a read's copy; null where it removed the recipe, undefined where it
   * has neither.
   */
  const plannedRecipe = (id: string) =>
    rowFirstNow(id, plannedFromRows, () => {
      const read = client.cache.readFragment({
        fragment: UseGenerateShoppingList_RecipeFragmentDoc,
        fragmentName: 'useGenerateShoppingList_recipe',
        from: { __typename: 'Recipe', id },
        variables: { ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE },
        optimistic: true,
      });
      return read ? plannedFromAnswer(read) : undefined;
    });

  // An imported recipe's ingredients link to catalog items on a server job, so
  // one read straight after the import holds `item: null` and the derive would
  // skip them: that recipe, and one the device lacks, is read once more.
  const readRecipes = async (ids: readonly string[]) => {
    const stale = ids.filter(id => {
      const planned = plannedRecipe(id);
      return planned === undefined || (planned !== null && !planned.linked);
    });
    if (stale.length > 0 && !apiUnavailable) {
      await Promise.all(
        stale.map(id =>
          client
            .query({
              query: GenerateShoppingListRecipeDocument,
              variables: {
                id,
                ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
              },
              fetchPolicy: 'network-only',
            })
            .catch(() => null),
        ),
      );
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

    const { inputs, displayNames, skipped, pantryCheck } =
      deriveShoppingListFromMealPlan(meals, {
        mealPlanId,
        checkPantry: options.checkPantry ?? true,
        pantry: pantryHeld,
      });

    if (inputs.length === 0) {
      toastService.info(t('generateShoppingList.nothingToAdd'));
      return null;
    }

    const listName =
      firstNonBlank(options.name)?.trim() ?? defaultListName(plan.name);
    const target = await targetList(
      options.shoppingListId,
      { name: listName, homeId: plan.homeId, mealPlanId },
      {
        items: inputs,
        rowOf: (line, listId) => rowOf(line, listId, displayNames),
      },
    );
    if (!target) return null;
    const { listId } = target;

    const addFailure = await addRows(
      listId,
      target.unsent,
      line => rowOf(line, listId, displayNames),
      t('generateShoppingList.generateFailed'),
    );

    if (addFailure) {
      toastService.error(addFailure.body);
      return null;
    }

    report({
      list: options.shoppingListId
        ? { made: false, name: options.shoppingListName }
        : { made: true, name: listName },
      added: inputs.length,
      skipped: skipped.length,
      pantryCheck,
      checkPantry: options.checkPantry,
    });
    Telemetry.trackEvent('shopping_list_generated_from_meal_plan', {
      meal_plan_id: mealPlanId,
      check_pantry: options.checkPantry ?? true,
      added_to_existing: !!options.shoppingListId,
      derived_lines: inputs.length,
      skipped_sources: skipped.length,
    });
    return { shoppingListId: listId, lineCount: inputs.length };
  };

  /**
   * Where the lines go and which are still to send, or null once a refused
   * create is presented. A new list is made with its lines and names its plan,
   * so one write does what a create, an add and a link did.
   */
  async function targetList(
    existingId: string | undefined,
    create: CreateShoppingListInput,
    lines: StartingLines<BatchAddShoppingListItemInput>,
  ) {
    if (existingId) return { listId: existingId, unsent: lines.items };
    const created = await createShoppingList(create, lines);
    if (created.status === 'created') {
      return { listId: created.shoppingList.id, unsent: created.unsent };
    }
    toastService.error(created.body);
    return null;
  }

  function rowOf(
    line: { id?: string | null; item: { itemId?: string | null } },
    listId: string,
    names: Map<string, string>,
  ) {
    if (!line.id) return null;
    return createLocalShoppingListItem(line.id, {
      shoppingListId: listId,
      itemName: names.get(line.id) ?? t('labels.item'),
      itemId: line.item.itemId,
    });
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
