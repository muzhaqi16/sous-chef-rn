import { act } from '@testing-library/react-native';
import { aMealPlan, noMealPlans } from '#/test-utils/builders/mealPlan';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { addDaysToKey } from '#domain/dateKey';
import { useStore } from '#store';
import { todayKey } from '#utils/dateUtils';
import { useActiveMealPlan } from '../useActiveMealPlan';

const renderActive = (currentPlanId: string | null, ...seed: Seed[]) =>
  renderHookOnDevice(() => useActiveMealPlan(currentPlanId), { seed });

const TODAY = todayKey();
const YESTERDAY = addDaysToKey(TODAY, -1);

/** A plan whose days start `from` days from today and run a week. */
const weekFrom = (id: string, from: number) =>
  aMealPlan({
    id,
    startsOn: addDaysToKey(TODAY, from),
    endsOn: addDaysToKey(TODAY, from + 6),
  });

beforeEach(() => {
  useStore.getState().setSelectedMealPlanId(null);
});

afterEach(() => {
  useStore.setState({ apiReachable: true });
});

describe('useActiveMealPlan', () => {
  it('prefers a picked plan that covers today, on whatever day it was picked', () => {
    useStore.setState({
      selectedMealPlanId: 'plan-picked',
      mealPlanPickedOn: YESTERDAY,
    });

    const { result } = renderActive(
      'plan-current',
      weekFrom('plan-current', 0),
      weekFrom('plan-picked', -2),
    );

    expect(result.current.activePlanId).toBe('plan-picked');
    expect(result.current.mealPlan?.id).toBe('plan-picked');
  });

  it('shows a picked plan of other days for the day it was picked, then the current one', () => {
    useStore.getState().setSelectedMealPlanId('plan-next');

    const { result } = renderActive(
      'plan-current',
      weekFrom('plan-current', 0),
      weekFrom('plan-next', 7),
    );
    expect(result.current.activePlanId).toBe('plan-next');

    act(() => {
      useStore.setState({ mealPlanPickedOn: YESTERDAY });
    });

    expect(result.current.activePlanId).toBe('plan-current');
    expect(useStore.getState().selectedMealPlanId).toBeNull();
  });

  it('keeps a picked plan of other days with no other to show', () => {
    useStore.setState({
      selectedMealPlanId: 'plan-over',
      mealPlanPickedOn: YESTERDAY,
    });

    const { result } = renderActive(null, weekFrom('plan-over', -9));

    expect(result.current.activePlanId).toBe('plan-over');
  });

  it('shows the current plan with nothing picked', () => {
    const { result } = renderActive(
      'plan-current',
      aMealPlan({ id: 'plan-current' }),
    );

    expect(result.current.activePlanId).toBe('plan-current');
  });

  // Deleted elsewhere, or the person left its home: the feed holds every plan
  // they reach, and this is not one.
  it('falls back from a pick outside the person reach, and drops the pick', () => {
    useStore.setState({ selectedMealPlanId: 'plan-gone' });

    const { result } = renderActive(
      'plan-current',
      aMealPlan({ id: 'plan-current' }),
    );

    expect(result.current.activePlanId).toBe('plan-current');
    // The persisted pick is dropped, so the next cold start doesn't repeat it.
    expect(useStore.getState().selectedMealPlanId).toBeNull();
  });

  it('shows nothing once no held plan is left', () => {
    useStore.setState({ selectedMealPlanId: 'plan-gone' });

    const { result } = renderActive(null, noMealPlans);

    expect(result.current.activePlanId).toBeNull();
  });

  // Going offline must never read as a deletion.
  it('keeps the pick while the feed has not brought every plan', () => {
    useStore.setState({ selectedMealPlanId: 'plan-picked' });

    const { result } = renderActive('plan-current');

    expect(result.current.activePlanId).toBe('plan-picked');
    expect(useStore.getState().selectedMealPlanId).toBe('plan-picked');
  });

  it('keeps the pick offline before the feed brought it', () => {
    useStore.setState({
      apiReachable: false,
      selectedMealPlanId: 'plan-picked',
    });

    const { result } = renderActive('plan-current');

    expect(result.current.activePlanId).toBe('plan-picked');
    expect(useStore.getState().selectedMealPlanId).toBe('plan-picked');
  });
});
