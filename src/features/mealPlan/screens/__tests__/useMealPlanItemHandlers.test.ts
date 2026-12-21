import { act } from '@testing-library/react-native';
import { aMealPlan, aPlannedMeal } from '#/test-utils/builders/mealPlan';
import { aRecipe } from '#/test-utils/builders/recipe';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { MealPlanSheet } from '#features/mealPlan/components/MealPlanSheets';
import { useActiveSheet } from '#hooks/ui/useActiveSheet';
import { useActiveMealPlan } from '../useActiveMealPlan';
import { useMealPlanItemHandlers } from '../useMealPlanItemHandlers';

/** A meal that states no servings, of a recipe for four, on a plan for six. */
const planWithPasta = () =>
  aMealPlan({
    id: 'plan-1',
    servings: 6,
    meals: [
      aPlannedMeal({
        id: 'mpi-1',
        recipe: { id: 'recipe-1' },
        customMealName: null,
      }),
    ],
  });

const renderHandlers = () =>
  renderHookOnDevice(
    () => {
      const sheets = useActiveSheet<MealPlanSheet>();
      const plan = useActiveMealPlan({
        currentPlanId: 'plan-1',
        planIds: ['plan-1'],
      });
      return {
        sheet: sheets.active?.type,
        ...useMealPlanItemHandlers({
          plan,
          selectedDate: new Date(2026, 0, 5),
          sheets,
        }),
      };
    },
    { seed: [planWithPasta(), aRecipe({ id: 'recipe-1', servings: 4 })] },
  );

describe('useMealPlanItemHandlers', () => {
  it("opens the cook for a recipe meal at the plan's servings when the meal states none", () => {
    const { result } = renderHandlers();

    act(() => result.current.toggle('mpi-1', false, true));

    expect(result.current.sheet).toBe('cook');
    expect(result.current.pendingCook).toMatchObject({
      id: 'mpi-1',
      recipeId: 'recipe-1',
      defaultServings: 6,
    });
  });
});
