import type {
  LeftOutMeal,
  LeftOutReason,
} from '#features/mealPlan/domain/leftOutMeal';
import type { TranslationKey } from '#i18n';
import type { Translate } from '#i18n/types';
import { cappedNames } from '#utils/cappedNames';
import { mealName } from './plannedMealText';

const REASON_KEYS: Record<LeftOutReason, TranslationKey<'mealPlan'>> = {
  unnamed: 'leftOutMeals.unnamed',
  slotTaken: 'leftOutMeals.slotTaken',
  recipeGone: 'leftOutMeals.recipeGone',
  recipeNotShared: 'leftOutMeals.recipeNotShared',
  refused: 'leftOutMeals.refused',
};

/** "Soup, Tacos were left out: their recipes are gone.", a sentence for each reason; '' for no meal. */
export const leftOutMealsText = (
  leftOut: readonly LeftOutMeal[],
  recipeNameOf: (id: string) => string | undefined,
  t: Translate<'mealPlan'>,
): string =>
  [...new Set(leftOut.map(({ reason }) => reason))]
    .map(reason => {
      const meals = leftOut.filter(meal => meal.reason === reason);
      // A recipe planned on several days is named once.
      const names = [
        ...new Set(meals.map(({ meal }) => mealName(meal, recipeNameOf, t))),
      ];
      const { shown, remainder } = cappedNames(names);
      return t(REASON_KEYS[reason], {
        count: names.length,
        names:
          remainder > 0
            ? t('dietaryAlerts.andMore', { label: shown, count: remainder })
            : shown,
      });
    })
    .join(' ');
