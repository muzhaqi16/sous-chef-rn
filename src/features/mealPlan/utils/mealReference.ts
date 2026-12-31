import type {
  MealReference,
  NewPlannedMeal,
  PlannedMeal,
} from '#entities/mealPlan/domain/mealPlan';

export interface MealNaming {
  readonly customMealName: string | null;
  readonly recipe: { readonly id: string } | null;
}

/**
 * A meal is sent naming a recipe or itself, so a meal naming neither has
 * nothing to send. Every derived copy reports such a row as skipped rather
 * than inventing a name for it.
 */
export function mealReferenceOf(meal: MealNaming): MealReference | null {
  if (meal.recipe?.id) return { recipeId: meal.recipe.id };
  if (meal.customMealName) return { customMealName: meal.customMealName };
  return null;
}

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
