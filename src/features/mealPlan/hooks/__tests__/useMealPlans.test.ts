import { act } from '@testing-library/react-native';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { landPlans, planRow } from '#/test-utils/fixtures/mealPlanFixtures';
import {
  dropReplicaForSeeds,
  landListRows,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { useStore } from '#store';
import { useMealPlans } from '../useMealPlans';

const TODAY = '2026-03-10';
const YESTERDAY = '2026-03-09';
const TOMORROW = '2026-03-11';
jest.mock('#hooks/app/useToday', () => ({ useToday: () => '2026-03-10' }));

const mockLoggedOut = { value: false };
jest.mock('#hooks/auth/useIsLoggedOut', () => ({
  useIsLoggedOut: () => mockLoggedOut.value,
}));

const plan = (id: string, startDate: string, endDate: string) =>
  planRow({ id, name: id, startDate, endDate });

beforeEach(() => {
  openReplicaForSeeds();
});

afterEach(() => {
  dropReplicaForSeeds();
  mockLoggedOut.value = false;
  useStore.setState({ apiReachable: true });
});

describe('useMealPlans', () => {
  it('is loading while the feed has not brought every plan', () => {
    const { result } = renderHookWithApollo(() => useMealPlans());

    expect(result.current.loading).toBe(true);
    expect(result.current.hasResult).toBe(false);
    expect(result.current.mealPlans).toEqual([]);
  });

  it('is not loading offline, where nothing more can come', () => {
    useStore.setState({ apiReachable: false });
    const { result } = renderHookWithApollo(() => useMealPlans());

    expect(result.current.loading).toBe(false);
    expect(result.current.hasResult).toBe(false);
  });

  it('answers no plans once the feed holds every plan and there are none', () => {
    landPlans([]);
    const { result } = renderHookWithApollo(() => useMealPlans());

    expect(result.current.loading).toBe(false);
    expect(result.current.hasResult).toBe(true);
    expect(result.current.mealPlans).toEqual([]);
    expect(result.current.currentPlan).toBeNull();
  });

  it('returns the held plans, newest first', () => {
    landPlans([
      plan('older', '2026-03-01', '2026-03-07'),
      plan('newer', TODAY, '2026-03-16'),
    ]);
    const { result } = renderHookWithApollo(() => useMealPlans());

    expect(result.current.mealPlans.map(held => held.id)).toEqual([
      'newer',
      'older',
    ]);
  });

  it('identifies the plan covering today as current', () => {
    landPlans([plan('active', YESTERDAY, TOMORROW)]);
    const { result } = renderHookWithApollo(() => useMealPlans());

    expect(result.current.currentPlan?.id).toBe('active');
    expect(result.current.todaysPlan?.id).toBe('active');
  });

  // A plan's last day is one of its days: it is current until that day ends.
  it.each([
    ['its last day', { startDate: '2026-03-04', endDate: TODAY }],
    ['its first day', { startDate: TODAY, endDate: '2026-03-16' }],
    ['the one day of a one-day plan', { startDate: TODAY, endDate: TODAY }],
  ])(
    'keeps a plan current on %s, over one starting tomorrow',
    (_label, days) => {
      landPlans([
        plan('upcoming', TOMORROW, '2026-03-17'),
        plan('today', days.startDate, days.endDate),
      ]);
      const { result } = renderHookWithApollo(() => useMealPlans());

      expect(result.current.mealPlans).toHaveLength(2);
      expect(result.current.currentPlan?.id).toBe('today');
    },
  );

  it('takes the upcoming plan as current once the other ended yesterday', () => {
    landPlans([
      plan('upcoming', TOMORROW, '2026-03-17'),
      plan('ended', '2026-03-03', YESTERDAY),
    ]);
    const { result } = renderHookWithApollo(() => useMealPlans());

    expect(result.current.currentPlan?.id).toBe('upcoming');
  });

  // Today names no plan once every plan has ended; the plan screens still open one.
  it('names no plan for today once every plan has ended, and opens the latest', () => {
    landPlans([plan('ended', '2026-03-03', YESTERDAY)]);
    const { result } = renderHookWithApollo(() => useMealPlans());

    expect(result.current.todaysPlan).toBeNull();
    expect(result.current.currentPlan?.id).toBe('ended');
  });

  it("follows a plan's own edit", () => {
    landPlans([plan('active', YESTERDAY, TOMORROW)]);
    const { result } = renderHookWithApollo(() => useMealPlans());
    expect(result.current.currentPlan?.name).toBe('active');

    act(() => {
      landListRows([
        { table: 'meal_plan', row: { id: 'active', name: 'Renamed' } },
      ]);
    });

    expect(result.current.currentPlan?.name).toBe('Renamed');
    expect(result.current.mealPlans[0]?.name).toBe('Renamed');
  });

  it('holds nothing while signed out', () => {
    mockLoggedOut.value = true;
    landPlans([plan('active', YESTERDAY, TOMORROW)]);
    const { result } = renderHookWithApollo(() => useMealPlans());

    expect(result.current.skipped).toBe(true);
    expect(result.current.loading).toBe(false);
    expect(result.current.mealPlans).toEqual([]);
  });
});
