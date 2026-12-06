import { act } from '@testing-library/react-native';
import { aMealPlan, aPlannedMeal } from '#/test-utils/builders/mealPlan';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import type { MealPlanSheet } from '#features/mealPlan/components/MealPlanSheets';
import { useActiveSheet } from '#hooks/ui/useActiveSheet';
import { useActiveMealPlan } from '../useActiveMealPlan';
import { useMealPlanItemHandlers } from '../useMealPlanItemHandlers';

jest.mock('#hooks/navigation/useAppNavigation');

/** A recipe meal that states no servings, on a plan for six. */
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
    { seed: [planWithPasta()] },
  );

// The cook's lock is the meal's as its row now holds it: after a conflict the
// feed brings the newer row, and the next confirm must send it.
describe('useMealPlanItemHandlers', () => {
  it('cooks a recipe meal at the lock its row holds now, not when it opened', () => {
    const { result } = renderHandlers();

    act(() => result.current.toggle('mpi-1', false, true));

    expect(result.current.sheet).toBe('cook');
    expect(result.current.pendingCook).toMatchObject({
      id: 'mpi-1',
      recipeId: 'recipe-1',
      defaultServings: 6,
    });
    const opened = result.current.pendingCook?.version ?? 0;

    act(() => {
      seedDevice(planWithPasta());
    });

    expect(result.current.pendingCook?.version).toBe(opened + 1);
  });
});
