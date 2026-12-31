import { anAccount } from '#/test-utils/builders/account';
import {
  aMealPlan,
  aPlanNotRead,
  noMealPlans,
} from '#/test-utils/builders/mealPlan';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { useStore } from '#store';
import { useMealPlans } from '../useMealPlans';

const TODAY = new Date(2026, 2, 10, 12);
const YESTERDAY = '2026-03-09';
const TOMORROW = '2026-03-11';

const signedIn = anAccount({ id: 'user-1' });

const plan = (id: string, startsOn: string, endsOn: string) =>
  aMealPlan({ id, startsOn: startsOn, endsOn: endsOn });

const renderPlans = (...seed: Seed[]) =>
  renderHookOnDevice(() => useMealPlans(), { seed });

beforeEach(() => {
  jest.useFakeTimers({ now: TODAY });
});

afterEach(() => {
  jest.useRealTimers();
  useStore.setState({ apiReachable: true });
});

describe('useMealPlans', () => {
  it('is loading while the feed has not brought every plan', () => {
    const { result } = renderPlans(signedIn);

    expect(result.current.loading).toBe(true);
    expect(result.current.hasResult).toBe(false);
    expect(result.current.mealPlans).toEqual([]);
  });

  it('gives today’s plan alone while the feed is still bringing the others', () => {
    const { result } = renderPlans(
      signedIn,
      plan('active', YESTERDAY, TOMORROW),
      aPlanNotRead,
    );

    expect(result.current.todaysPlan?.id).toBe('active');
    expect(result.current.currentPlan?.id).toBe('active');
    expect(result.current.loading).toBe(true);
    expect(result.current.hasResult).toBe(false);
    expect(result.current.mealPlans.map(({ id }) => id)).toEqual(['active']);
  });

  it('is not loading offline, where nothing more can come', () => {
    useStore.setState({ apiReachable: false });
    const { result } = renderPlans(signedIn);

    expect(result.current.loading).toBe(false);
    expect(result.current.hasResult).toBe(false);
  });

  it('answers no plans once the feed holds every plan and there are none', () => {
    const { result } = renderPlans(signedIn, noMealPlans);

    expect(result.current.loading).toBe(false);
    expect(result.current.hasResult).toBe(true);
    expect(result.current.mealPlans).toEqual([]);
    expect(result.current.currentPlan).toBeNull();
  });

  it('opens on the plan covering the device’s day, over a newer one', () => {
    const { result } = renderPlans(
      signedIn,
      plan('active', YESTERDAY, TOMORROW),
      plan('upcoming', '2026-03-20', '2026-03-26'),
    );

    expect(result.current.mealPlans).toHaveLength(2);
    expect(result.current.currentPlan?.id).toBe('active');
    expect(result.current.todaysPlan?.id).toBe('active');
  });

  it('opens on the plan made last of those that start together, as the API does', () => {
    const made = (id: string, createdAt: string) =>
      aMealPlan({ id, createdAt, startsOn: YESTERDAY, endsOn: TOMORROW });
    const { result } = renderPlans(
      signedIn,
      made('a-first', '2026-03-01T08:00:00.000Z'),
      made('b-last', '2026-03-02T08:00:00.000Z'),
    );

    expect(result.current.currentPlan?.id).toBe('b-last');
  });

  // Today names no plan once every plan has ended; the plan screens still open one.
  it('names no plan for today once every plan has ended, and opens the latest', () => {
    const { result } = renderPlans(
      signedIn,
      plan('older', '2026-02-23', '2026-03-01'),
      plan('ended', '2026-03-03', YESTERDAY),
    );

    expect(result.current.todaysPlan).toBeNull();
    expect(result.current.currentPlan?.id).toBe('ended');
  });

  it('holds nothing while signed out', () => {
    const { result } = renderPlans(plan('active', YESTERDAY, TOMORROW));

    expect(result.current.skipped).toBe(true);
    expect(result.current.loading).toBe(false);
    expect(result.current.mealPlans).toEqual([]);
  });
});
