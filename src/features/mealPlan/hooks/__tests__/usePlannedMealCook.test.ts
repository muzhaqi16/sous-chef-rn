import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { aMealPlan, aPlannedMeal } from '#/test-utils/builders/mealPlan';
import { aPantry } from '#/test-utils/builders/pantry';
import { aRecipe } from '#/test-utils/builders/recipe';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { useMealPlan } from '#features/mealPlan/hooks/useMealPlan';
import { useStore } from '#store';
import { usePlannedMealCook } from '../usePlannedMealCook';

/** A meal that states no servings, of a recipe for four, on a plan for six. */
const planWithPasta = () =>
  aMealPlan({
    id: 'plan-1',
    homeId: 'home-1',
    servings: 6,
    meals: [
      aPlannedMeal({
        id: 'mpi-1',
        recipe: { id: 'recipe-1' },
        customMealName: null,
      }),
    ],
  });

const renderCooking = (seed: readonly Seed[] = []) =>
  renderHookOnDevice(
    () => {
      const { mealPlan, meals, refetch } = useMealPlan('plan-1');
      const { toggleOn, cook } = usePlannedMealCook({
        meals,
        planOf: () => mealPlan,
        refetch,
        startedFrom: 'plan',
      });
      return { toggle: toggleOn(mealPlan), cook };
    },
    {
      seed: [
        anAccount(),
        planWithPasta(),
        aRecipe({ id: 'recipe-1', name: 'Pasta', servings: 4 }),
        ...seed,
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

  it('draws on a pantry of the plan’s home, the selected one only where it is there', () => {
    const pantries = [
      aPantry({ id: 'kitchen', homeId: 'home-1', isDefault: true }),
      aPantry({ id: 'cellar', homeId: 'home-1', selected: true }),
    ];
    const { result, rerender } = renderCooking([
      ...pantries,
      aHome({ id: 'home-2' }),
      aHome({ id: 'home-1' }),
    ]);
    const pantryCooked = () => {
      act(() => result.current.toggle?.('mpi-1', false, true));
      return result.current.cook.meal?.pantry;
    };
    expect(pantryCooked()).toEqual({ homeId: 'home-1', pantryId: 'cellar' });

    act(() => {
      useStore.setState({ selectedHomeId: 'home-2', selectedPantryId: null });
    });
    rerender({});
    expect(pantryCooked()).toEqual({ homeId: 'home-1', pantryId: 'kitchen' });
  });
});
