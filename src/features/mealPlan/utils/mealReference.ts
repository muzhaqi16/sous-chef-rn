import type {
  MealReference,
  NewPlannedMeal,
  PlannedMeal,
} from '#entities/mealPlan/domain/mealPlan';

interface MealNaming {
  readonly customMealName: string | null;
  readonly recipe: { readonly id: string } | null;
}

/**
 * A meal is sent naming a recipe or itself, so a meal naming neither has
 * nothing to send. Every derived copy leaves such a meal out and says so,
 * rather than inventing a name for it.
 */
export function mealReferenceOf(meal: MealNaming): MealReference | null {
  if (meal.recipe?.id) return { recipeId: meal.recipe.id };
  if (meal.customMealName) return { customMealName: meal.customMealName };
  return null;
}

/** A reference as the meal that states it names itself. */
export const namingOf = (meal: MealReference): MealNaming => ({
  recipe: 'recipeId' in meal ? { id: meal.recipeId } : null,
  customMealName: 'customMealName' in meal ? meal.customMealName : null,
});

/**
 * What a meal says of itself, to state it again on another day, plan or
 * template; null when it names nothing.
 */
export function restatedMeal({
  mealType,
  servings,
  notes,
  ...named
}: MealNaming & Pick<PlannedMeal, 'mealType' | 'servings' | 'notes'>): Pick<
  NewPlannedMeal,
  'mealType' | 'meal' | 'servings' | 'notes'
> | null {
  const meal = mealReferenceOf(named);
  return (
    meal && {
      mealType,
      meal,
      ...(servings != null && { servings }),
      ...(notes != null && { notes }),
    }
  );
}

/** A planned meal stated again on a plan, with its calories: no template keeps them. */
export function restatedPlannedMeal({
  calories,
  ...meal
}: Parameters<typeof restatedMeal>[0] & Pick<PlannedMeal, 'calories'>): Pick<
  NewPlannedMeal,
  'mealType' | 'meal' | 'servings' | 'notes' | 'calories'
> | null {
  const restated = restatedMeal(meal);
  return restated && { ...restated, ...(calories != null && { calories }) };
}
