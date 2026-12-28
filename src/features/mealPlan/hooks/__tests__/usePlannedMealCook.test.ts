import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aMealPlan, aPlannedMeal } from '#/test-utils/builders/mealPlan';
import { aRecipe } from '#/test-utils/builders/recipe';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { useMealPlan } from '#features/mealPlan/screens/useMealPlan';
import { usePlannedMealCook } from '../usePlannedMealCook';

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

const renderCooking = () =>
  renderHookOnDevice(
    () => usePlannedMealCook({ ...useMealPlan('plan-1'), startedFrom: 'plan' }),
    {
      seed: [
        anAccount(),
        planWithPasta(),
        aRecipe({ id: 'recipe-1', name: 'Pasta', servings: 4 }),
      ],
    },
  );

describe('usePlannedMealCook', () => {
  it("opens the cook for a recipe meal at the plan's servings when the meal states none", () => {
    const { result } = renderCooking();

    act(() => result.current.toggle?.('mpi-1', false, true));

    expect(result.current.cook).toMatchObject({
      visible: true,
      meal: { id: 'mpi-1', recipeId: 'recipe-1', defaultServings: 6 },
    });
  });
});
