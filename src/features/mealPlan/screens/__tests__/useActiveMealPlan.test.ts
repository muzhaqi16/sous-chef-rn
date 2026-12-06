import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { landPlans, planRow } from '#/test-utils/fixtures/mealPlanFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { useStore } from '#store';
import { useActiveMealPlan } from '../useActiveMealPlan';

const renderActive = (currentPlanId: string | null, planIds: string[]) =>
  renderHookWithApollo(() => useActiveMealPlan({ currentPlanId, planIds }));

beforeEach(() => {
  openReplicaForSeeds();
  useStore.setState({ selectedMealPlanId: null });
});

afterEach(() => {
  dropReplicaForSeeds();
  useStore.setState({ apiReachable: true });
});

describe('useActiveMealPlan', () => {
  it('prefers the persisted selection over the current plan', () => {
    landPlans([
      planRow({ id: 'plan-current' }),
      planRow({ id: 'plan-picked' }),
    ]);
    useStore.setState({ selectedMealPlanId: 'plan-picked' });

    const { result } = renderActive('plan-current', [
      'plan-current',
      'plan-picked',
    ]);

    expect(result.current.activePlanId).toBe('plan-picked');
    expect(result.current.mealPlan?.id).toBe('plan-picked');
  });

  it('shows the current plan with nothing picked', () => {
    landPlans([planRow({ id: 'plan-current' })]);

    const { result } = renderActive('plan-current', ['plan-current']);

    expect(result.current.activePlanId).toBe('plan-current');
  });

  // Deleted elsewhere, or the person left its home: the feed holds every plan
  // they reach, and this is not one.
  it('falls back from a pick outside the person reach, and drops the pick', () => {
    landPlans([planRow({ id: 'plan-current' })]);
    useStore.setState({ selectedMealPlanId: 'plan-gone' });

    const { result } = renderActive('plan-current', ['plan-current']);

    expect(result.current.activePlanId).toBe('plan-current');
    // The persisted pick is dropped, so the next cold start doesn't repeat it.
    expect(useStore.getState().selectedMealPlanId).toBeNull();
  });

  it('shows nothing once no held plan is left', () => {
    landPlans([]);
    useStore.setState({ selectedMealPlanId: 'plan-gone' });

    const { result } = renderActive(null, []);

    expect(result.current.activePlanId).toBeNull();
  });

  // Going offline must never read as a deletion.
  it('keeps the pick while the feed has not brought every plan', () => {
    useStore.setState({ selectedMealPlanId: 'plan-picked' });

    const { result } = renderActive('plan-current', ['plan-current']);

    expect(result.current.activePlanId).toBe('plan-picked');
    expect(useStore.getState().selectedMealPlanId).toBe('plan-picked');
  });

  it('keeps the pick offline before the feed brought it', () => {
    useStore.setState({
      apiReachable: false,
      selectedMealPlanId: 'plan-picked',
    });

    const { result } = renderActive('plan-current', ['plan-current']);

    expect(result.current.activePlanId).toBe('plan-picked');
    expect(useStore.getState().selectedMealPlanId).toBe('plan-picked');
  });
});
