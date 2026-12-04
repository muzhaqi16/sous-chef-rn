import { act } from '@testing-library/react-native';
import {
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { operationLog } from '#/test-utils/operationLog';
import {
  landPlans,
  planRow,
  recipeDinner,
} from '#/test-utils/fixtures/mealPlanFixtures';
import {
  dropReplicaForSeeds,
  landListRows,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { MealPlanFiguresDocument } from '../useMealPlanFigures.generated';
import { useMealPlanFigures } from '../useMealPlanFigures';

let log = operationLog();

const figures = () =>
  recordMock(MealPlanFiguresDocument, {
    data: { mealPlan: { id: 'plan-1' } },
  });

const renderFigures = (asked: ReturnType<typeof figures>) =>
  renderHookWithApollo(() => useMealPlanFigures('plan-1'), {
    links: [log.link],
    operationMocks: [asked.mock],
  });

beforeEach(() => {
  log = operationLog();
  openReplicaForSeeds();
});

afterEach(() => {
  dropReplicaForSeeds();
});

describe('useMealPlanFigures', () => {
  it('asks nothing before the device holds the plan', async () => {
    const asked = figures();

    renderFigures(asked);
    await act(async () => undefined);

    expect(asked.fired).toEqual([]);
  });

  it('asks again when the server adds a meal to the plan', async () => {
    landPlans(
      [planRow({ id: 'plan-1' })],
      [recipeDinner({ id: 'mpi-1', mealPlanId: 'plan-1' })],
    );
    const asked = figures();
    renderFigures(asked);
    await log.landed(MealPlanFiguresDocument);

    act(() => {
      landListRows([
        {
          table: 'meal_plan_item',
          row: { ...recipeDinner({ id: 'mpi-2', mealPlanId: 'plan-1' }) },
        },
      ]);
    });
    await log.landed(MealPlanFiguresDocument, 2);

    expect(asked.fired).toHaveLength(2);
  });
});
