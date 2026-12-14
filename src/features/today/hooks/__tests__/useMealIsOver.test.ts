import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { memoryLifecycle } from '#/test-utils/memoryPlatform';
import { MEAL_TYPE_ORDER } from '#domain/mealTypeOrder';
import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import { MealTimesDocument } from '../useMealIsOver.generated';
import { useMealIsOver, useMealTypeNow } from '../useMealIsOver';

/** The times the API states today. */
const API_TIMES: { mealType: MealType; time: string | null }[] = [
  { mealType: 'BREAKFAST', time: '08:00' },
  { mealType: 'BRUNCH', time: '10:30' },
  { mealType: 'LUNCH', time: '12:30' },
  { mealType: 'SNACK', time: null },
  { mealType: 'DINNER', time: '18:30' },
  { mealType: 'DESSERT', time: null },
];

const at = (hours: number, minutes = 0) =>
  new Date(2026, 11, 1, hours, minutes);

async function renderAt(
  time: Date,
  { mealTimes = API_TIMES, held = false } = {},
) {
  jest.setSystemTime(time);
  // Its own server: a second render in one case waits for its own answer.
  const server = new EdgeServer().answers(MealTimesDocument, {
    me: { id: 'user-1', mealTimes },
  });
  if (held) server.holds(MealTimesDocument);
  const view = renderHookOnDevice(() => useMealIsOver(), {
    link: server.link,
  });
  if (!held) await server.answered(MealTimesDocument);
  return view;
}

/** The meals over at `time`, in the day's order. */
async function overAt(time: Date, mealTimes = API_TIMES) {
  const { result } = await renderAt(time, { mealTimes });
  return MEAL_TYPE_ORDER.filter(mealType => result.current(mealType));
}

describe('useMealIsOver', () => {
  beforeEach(() => {
    // Only the clock: Apollo's own timers still run.
    jest.useFakeTimers({
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'requestIdleCallback',
        'cancelIdleCallback',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
      ],
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('ends no meal until the times are read', async () => {
    const { result } = await renderAt(at(23, 59), { held: true });

    expect(MEAL_TYPE_ORDER.filter(type => result.current(type))).toEqual([]);
  });

  it('holds every meal before the day starts', async () => {
    expect(await overAt(at(0, 48))).toEqual([]);
  });

  it('ends a meal once a meal later in the day is due', async () => {
    expect(await overAt(at(10, 29))).toEqual([]);
    expect(await overAt(at(10, 30))).toEqual(['BREAKFAST']);
    expect(await overAt(at(12, 30))).toEqual(['BREAKFAST', 'BRUNCH']);
    // A snack has no time of its own: dinner, later in the day, ends it.
    expect(await overAt(at(18, 30))).toEqual([
      'BREAKFAST',
      'BRUNCH',
      'LUNCH',
      'SNACK',
    ]);
  });

  it('keeps dinner and dessert to the end of the day', async () => {
    const over = await overAt(at(23, 59));

    expect(over).not.toContain('DINNER');
    expect(over).not.toContain('DESSERT');
  });

  it('follows the times the API states', async () => {
    const lateLunch = API_TIMES.map(entry =>
      entry.mealType === 'LUNCH' ? { ...entry, time: '14:00' } : entry,
    );

    expect(await overAt(at(13), lateLunch)).toEqual(['BREAKFAST']);
    expect(await overAt(at(14), lateLunch)).toEqual(['BREAKFAST', 'BRUNCH']);
  });

  it('reads the clock again when the app returns to the foreground', async () => {
    const { result } = await renderAt(at(9));
    expect(result.current('BREAKFAST')).toBe(false);

    act(() => memoryLifecycle().moveTo('background'));
    jest.setSystemTime(at(13));
    act(() => memoryLifecycle().moveTo('active'));

    expect(result.current('BREAKFAST')).toBe(true);
  });
});

describe('useMealTypeNow', () => {
  beforeEach(() => {
    jest.useFakeTimers({
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'requestIdleCallback',
        'cancelIdleCallback',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
      ],
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  async function nowAt(time: Date, { held = false } = {}) {
    jest.setSystemTime(time);
    const server = new EdgeServer().answers(MealTimesDocument, {
      me: { id: 'user-1', mealTimes: API_TIMES },
    });
    if (held) server.holds(MealTimesDocument);
    const { result } = renderHookOnDevice(() => useMealTypeNow(), {
      link: server.link,
    });
    if (!held) await server.answered(MealTimesDocument);
    return result.current;
  }

  it('names no meal until the times are read', async () => {
    expect(await nowAt(at(9), { held: true })).toBeNull();
  });

  it('names the meal whose part of the day it is', async () => {
    expect(await nowAt(at(5))).toBe('BREAKFAST');
    expect(await nowAt(at(10, 29))).toBe('BREAKFAST');
    expect(await nowAt(at(10, 30))).toBe('BRUNCH');
    expect(await nowAt(at(15))).toBe('LUNCH');
    expect(await nowAt(at(23))).toBe('DINNER');
  });
});
