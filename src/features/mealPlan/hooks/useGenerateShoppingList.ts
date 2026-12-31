import { useState } from 'react';
import { feedEngine } from '#apollo/feed/feedEngine';
import { heldOpenedStackIds } from '#entities/pantryItem/pantryItemData';
import { heldRecipeLinesNow } from '#entities/recipe/recipeData';
import {
  heldMealPlan,
  heldPlanMeals,
} from '#features/mealPlan/offline/useRowMealPlans';
import { usePlanPantryMatches } from '#features/mealPlan/offline/planPantryMatches';
import {
  deriveShoppingListFromMealPlan,
  mealsToShopFor,
  type DerivedShoppingList,
  type MealToShopFor,
  type PlannedRecipe,
} from '#features/mealPlan/domain/deriveShoppingListFromMealPlan';
import {
  deviceCover,
  serverCover,
  uncheckedCover,
  type PantryCover,
} from '#features/mealPlan/domain/pantryCover';
import { madeListAfter } from '#features/mealPlan/domain/madeList';
import { updateMadeList } from '#features/mealPlan/store/madeLists';
import { whyListedText } from '#features/mealPlan/utils/heldFoodText';
import type { NewListLine } from '#entities/shoppingList/domain/listLine';
import {
  listNameOf,
  type NewShoppingList,
} from '#entities/shoppingList/domain/shoppingList';
import { heldLinesToBuy } from '#entities/shoppingList/shoppingListData';
import { useHeldMealPlan } from '#entities/mealPlan/mealPlanData';
import { useUnitIndex } from '#entities/unit/unitData';
import { useAddShoppingRows } from '#features/shoppingList/hooks/useAddShoppingRows';
import { useCreateShoppingList } from '#features/shoppingList/hooks/useCreateShoppingList';
import { usePantryQuery } from '#features/pantry/hooks/usePantryQuery';
import { useToday } from '#hooks/app/useToday';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import {
  useIsApiUnavailable,
  useSetSelectedShoppingListId,
  useUsesWithoutAccount,
} from '#store/useAppStore';
import { toastService } from '#services/toastService';
import { Telemetry } from '#services/telemetry';
import { useTranslation, type TranslateFn } from '#i18n';
import { firstNonBlank } from '#domain/firstNonBlank';
import { generateEntityId } from '#utils/generateEntityId';
import { MAX_RECIPE_INGREDIENTS } from '#domain/recipeIngredientsPaging';
import { usePlanPantry } from './usePlanPantry';

/** A planned recipe as the derive reads it. */
interface HeldRecipe extends PlannedRecipe {
  name: string;
  /** More lines than the derive takes: it would miss some. */
  overLimit: boolean;
}

/**
 * A recipe's lines as the device holds them: null where it removed the
 * recipe, undefined before the feed has read it.
 */
const heldRecipe = (id: string): HeldRecipe | null | undefined => {
  const recipe = heldRecipeLinesNow(id);
  if (!recipe) return recipe;
  return {
    id: recipe.id,
    name: recipe.name,
    servings: recipe.servings,
    ingredients: recipe.lines.map(({ id: lineId, name, ...line }) => ({
      id: lineId,
      name,
      needed:
        line.quantity !== null && line.unit
          ? { quantity: line.quantity, unitId: line.unit.id }
          : null,
      isOptional: line.isOptional,
      isBasic: line.isBasic,
      itemId: line.item?.id ?? null,
    })),
    overLimit: recipe.lines.length > MAX_RECIPE_INGREDIENTS,
  };
};

/**
 * How the pantry was looked in: whole, by the server or on a phone that holds
 * the only copy; in part, by what the device alone can tell; not at all, as
 * the device does not hold it; or left out as the person asked.
 */
type PantryCheck = 'matched' | 'partial' | 'none' | 'off';

/** What the caller may choose; the plan's meals come from its rows. */
export interface GenerateShoppingListOptions {
  /** Plans in place of the hook's own; the list is linked to the first. */
  mealPlanIds?: readonly string[];
  /** Only these of their meals still to cook. */
  mealIds?: ReadonlySet<string>;
  checkPantry?: boolean;
  name?: string;
  shoppingListId?: string;
}

/**
 * Builds the list from the plans' rows, so it works offline: a create carrying
 * the lines and the plan, then batch adds for any past its 50, every one
 * queued and keyed by a client-minted id. Online the server matches the
 * ingredients to the pantry first.
 */
export function useGenerateShoppingList(ownPlanId: string | null) {
  const { t } = useTranslation('mealPlan');
  const { plan: ownPlan } = useHeldMealPlan(ownPlanId);
  const { pantryId } = usePlanPantry(ownPlan?.homeId ?? null);
  const today = useToday();
  const units = useUnitIndex();
  const system = useReadingSystem();
  const withoutAccount = useUsesWithoutAccount();
  const setSelectedShoppingListId = useSetSelectedShoppingListId();
  const readPantryMatches = usePlanPantryMatches();
  const [deriving, setDeriving] = useState(false);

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
    if (!apiUnavailable && ids.some(id => heldRecipe(id) === undefined)) {
      feedEngine.catchUp();
      await feedEngine.whenSettled();
    }
    return ids.map(heldRecipe);
  };

  const lookInPantry = async (
    meals: readonly MealToShopFor[],
    checkPantry: boolean,
  ): Promise<{ check: PantryCheck; coverOf: PantryCover }> => {
    if (!checkPantry) return { check: 'off', coverOf: uncheckedCover };
    const { hasResult, pantryItems } = pantry.state;
    if (!pantryId || !hasResult) {
      return { check: 'none', coverOf: uncheckedCover };
    }
    const answers = apiUnavailable
      ? null
      : await readPantryMatches({ pantryId, today }, meals);
    const held = { stacks: pantryItems, units, system };
    return answers
      ? { check: 'matched', coverOf: serverCover(answers, held) }
      : {
          check: withoutAccount ? 'matched' : 'partial',
          coverOf: deviceCover(held, {
            byName: withoutAccount,
            opened: heldOpenedStackIds(),
          }),
        };
  };

  /** What the plan asks for; null once the reason there is nothing is said. */
  const derive = async (
    plans: readonly { id: string; planServings: number }[],
    { mealIds, checkPantry = true }: GenerateShoppingListOptions,
  ): Promise<(DerivedShoppingList & { check: PantryCheck }) | null> => {
    const meals = mealsToShopFor(
      plans.map(({ id, planServings }) => ({
        id,
        servings: planServings,
        meals: heldPlanMeals(id),
      })),
      { today, only: mealIds },
    );
    if (meals.length === 0) {
      toastService.info(t('generateShoppingList.nothingLeft'));
      return null;
    }
    const recipes = await readRecipes([
      ...new Set(meals.flatMap(meal => meal.recipeId ?? [])),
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
    // A recipe the device removed, or one with no lines, adds nothing and is
    // asked about nowhere: the server answers both as it does one it can't read.
    const held = new Map(
      recipes.flatMap((recipe): [string, HeldRecipe][] =>
        recipe ? [[recipe.id, recipe]] : [],
      ),
    );
    const hasLines = (id: string) => !!held.get(id)?.ingredients.length;
    const { check, coverOf } = await lookInPantry(
      meals.filter(({ recipeId }) => recipeId !== null && hasLines(recipeId)),
      checkPantry,
    );
    return {
      check,
      ...deriveShoppingListFromMealPlan(meals, {
        recipes: held,
        units,
        coverOf,
        byName: withoutAccount,
        today,
        noteOf: why => whyListedText(why, { t, units }),
        mintId: generateEntityId,
      }),
    };
  };

  const generateShoppingList = async (
    options: GenerateShoppingListOptions = {},
  ) => {
    const planIds = options.mealPlanIds ?? (ownPlanId ? [ownPlanId] : []);
    const plans = planIds.flatMap(id => heldMealPlan(id) ?? []);
    const [plan] = plans;
    if (!plan || plans.length < planIds.length) {
      toastService.error(t('mealPlan.needsThePlan'));
      return null;
    }
    setDeriving(true);
    const derived = await derive(plans, options);
    setDeriving(false);
    if (!derived) return null;
    const { lines, toBuy, atHome, toCheck, check } = derived;
    const detail = summaryDetail(t, toCheck, check);
    if (lines.length === 0) {
      if (atHome.length + toCheck.length > 0) {
        toastService.info(t('generateShoppingList.nothingToBuy'), { detail });
      } else {
        toastService.info(t('generateShoppingList.nothingToAdd'));
      }
      return null;
    }

    const listId = await addTo(
      options.shoppingListId,
      {
        name:
          firstNonBlank(options.name)?.trim() ??
          listNameOf(
            t('generateShoppingList.defaultName', { name: plan.name }),
          ),
        homeId: plan.homeId,
        mealPlanId: plan.id,
      },
      lines,
    );
    if (!listId) return null;

    await updateMadeList(listId, earlier =>
      madeListAfter(
        earlier,
        derived,
        {
          pantryId: check === 'none' || check === 'off' ? null : pantryId,
          isPartlyChecked: check === 'partial',
        },
        heldLinesToBuy(listId),
      ),
    );
    setSelectedShoppingListId(listId);
    toastService.success(
      [
        t('generateShoppingList.toBuy', { count: toBuy.length }),
        ...(atHome.length > 0
          ? [t('generateShoppingList.atHome', { count: atHome.length })]
          : []),
      ].join(' · '),
      { detail },
    );
    Telemetry.trackEvent('shopping_list_generated_from_meal_plan', {
      meal_plan_id: plan.id,
      pantry_check: check,
      added_to_existing: !!options.shoppingListId,
      derived_lines: lines.length,
      at_home: atHome.length,
      to_check: toCheck.length,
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
    loading: deriving || creating || adding,
  };
}

/**
 * What the counts leave to say: what to check for, which is on no list, then
 * how little of the pantry was looked in.
 */
function summaryDetail(
  t: TranslateFn<'mealPlan'>,
  toCheck: readonly { name: string }[],
  check: PantryCheck,
): string | undefined {
  const parts: string[] = [];
  if (toCheck.length > 0) {
    parts.push(
      t('generateShoppingList.checkYouHave', {
        names: toCheck.map(({ name }) => name).join(', '),
      }),
    );
  }
  if (check === 'none') parts.push(t('generateShoppingList.pantryNotChecked'));
  if (check === 'partial') {
    parts.push(t('generateShoppingList.pantryPartlyChecked'));
  }
  return parts.length > 0 ? parts.join('\n') : undefined;
}
