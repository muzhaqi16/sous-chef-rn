import type { DietaryVerdict } from '#features/mealPlan/domain/dietaryFit';
import type {
  DinnerWeek,
  WeekBasis,
} from '#features/mealPlan/domain/dinnerWeek';
import { useDietaryCheck } from '#features/mealPlan/offline/dietaryCheck';
import { useHeldRestrictions } from '#features/profile/hooks/useHeldRestrictions';
import { useIsApiUnavailable, useSelectedPantryId } from '#store/useAppStore';

/** What was found in each recipe a week has considered, by recipe id. */
export type Verdicts = ReadonlyMap<string, DietaryVerdict>;

const recipesProposedIn = (week: DinnerWeek): readonly string[] =>
  week.nights.flatMap(night =>
    night.kind === 'proposed' ? [night.dinner.recipe.id] : [],
  );

/**
 * Chooses dinners a home's restrictions allow: the server judges each one
 * chosen, and those it flags are chosen again.
 */
export function useScreenedWeek(homeId: string | null) {
  const { restrictions, complete } = useHeldRestrictions(homeId);
  const offline = useIsApiUnavailable();
  const pantryId = useSelectedPantryId();
  const check = useDietaryCheck();

  const verdictOn = async (recipeId: string): Promise<DietaryVerdict> => {
    if (complete && restrictions.length === 0) return 'clear';
    return offline || !homeId
      ? 'unchecked'
      : check(recipeId, { homeId, pantryId });
  };

  const chooseScreened = async (
    choose: (basis: WeekBasis) => DinnerWeek,
    basis: WeekBasis,
    known: Verdicts,
  ): Promise<{ week: DinnerWeek; verdicts: Verdicts }> => {
    const week = choose({
      ...basis,
      candidates: basis.candidates.filter(
        ({ recipe }) => known.get(recipe.id) !== 'flagged',
      ),
    });
    const unread = recipesProposedIn(week).filter(id => !known.has(id));
    if (unread.length === 0) return { week, verdicts: known };
    const read = await Promise.all(
      unread.map(
        async (id): Promise<[string, DietaryVerdict]> => [
          id,
          await verdictOn(id),
        ],
      ),
    );
    return chooseScreened(choose, basis, new Map([...known, ...read]));
  };

  return { restrictions, chooseScreened };
}
