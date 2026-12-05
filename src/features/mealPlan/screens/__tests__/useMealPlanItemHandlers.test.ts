import { act } from '@testing-library/react-native';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { recipeDinner } from '#/test-utils/fixtures/mealPlanFixtures';
import type { ActiveMealPlan } from '../useActiveMealPlan';
import { useMealPlanItemHandlers } from '../useMealPlanItemHandlers';

jest.mock('#hooks/navigation/useAppNavigation');
jest.mock('#features/mealPlan/hooks/useMealPlanItemActions', () => ({
  useMealPlanItemActions: () => ({
    createItem: jest.fn(),
    toggleCompleted: jest.fn(),
    deleteItem: jest.fn(),
  }),
}));

/** A recipe meal on the plan, at the version its row holds. */
const recipeMeal = (version: number) =>
  recipeDinner({ id: 'mpi-1', version, cookingLogId: null });

const planWith = (meal: ReturnType<typeof recipeMeal>): ActiveMealPlan =>
  ({
    activePlanId: 'plan-1',
    mealPlan: null,
    meals: [meal],
  } as Partial<ActiveMealPlan> as ActiveMealPlan);

const sheets = { active: null, open: jest.fn(), close: jest.fn() };

// The cook's version is the meal's as its row now holds it: after a conflict
// the feed brings the newer row, and the next confirm must send it.
describe('useMealPlanItemHandlers', () => {
  it('cooks the meal at the version the plan holds now, not when it opened', () => {
    let plan = planWith(recipeMeal(2));
    const { result, rerender } = renderHookWithApollo(() =>
      useMealPlanItemHandlers({ plan, selectedDate: new Date(), sheets }),
    );

    act(() => result.current.toggle('mpi-1', false, true));
    expect(result.current.pendingCook?.version).toBe(2);

    plan = planWith(recipeMeal(3));
    rerender({});

    expect(result.current.pendingCook).toMatchObject({
      id: 'mpi-1',
      version: 3,
    });
  });
});
