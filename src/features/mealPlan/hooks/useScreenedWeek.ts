import type { DietaryVerdicts } from '#features/mealPlan/domain/dietaryFit';
import type {
  DinnerWeek,
  WeekBasis,
} from '#features/mealPlan/domain/dinnerWeek';
import { useDietaryCheck } from '#features/mealPlan/offline/dietaryCheck';
import { useHeldRestrictions } from '#features/profile/hooks/useHeldRestrictions';
import { useIsApiUnavailable, useSelectedPantryId } from '#store/useAppStore';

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

  const verdictsOn = async (
    recipeIds: readonly string[],
  ): Promise<DietaryVerdicts> => {
    if (complete && restrictions.length === 0) {
      return new Map(recipeIds.map(id => [id, 'clear']));
    }
    return offline || !homeId
      ? new Map(recipeIds.map(id => [id, 'unchecked']))
      : check(recipeIds, { homeId, pantryId });
  };

  const chooseScreened = async (
    choose: (basis: WeekBasis) => DinnerWeek,
    basis: WeekBasis,
    known: DietaryVerdicts,
  ): Promise<{ week: DinnerWeek; verdicts: DietaryVerdicts }> => {
    const week = choose({
      ...basis,
      candidates: basis.candidates.filter(
        ({ recipe }) => known.get(recipe.id) !== 'flagged',
      ),
    });
    const unread = recipesProposedIn(week).filter(id => !known.has(id));
    if (unread.length === 0) return { week, verdicts: known };
    const read = await verdictsOn(unread);
    return chooseScreened(choose, basis, new Map([...known, ...read]));
  };

  return { restrictions, chooseScreened };
}
