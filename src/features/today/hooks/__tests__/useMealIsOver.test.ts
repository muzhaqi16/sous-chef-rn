import { act } from '@testing-library/react-native';
import {
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { memoryLifecycle } from '#/test-utils/memoryPlatform';
import { operationLog } from '#/test-utils/operationLog';
import { MealType } from '#graphql/generated/schemaTypes';
import { MEAL_TYPE_ORDER } from '#domain/mealTypeOrder';
import { MealTimesDocument } from '../useMealIsOver.generated';
import { useMealIsOver } from '../useMealIsOver';

/** The times the API states today. */
const API_TIMES = [
  { mealType: MealType.Breakfast, time: '08:00' },
  { mealType: MealType.Brunch, time: '10:30' },
  { mealType: MealType.Lunch, time: '12:30' },
  { mealType: MealType.Snack, time: null },
  { mealType: MealType.Dinner, time: '18:30' },
  { mealType: MealType.Dessert, time: null },
];

const at = (hours: number, minutes = 0) =>
  new Date(2026, 11, 1, hours, minutes);

async function renderAt(
  time: Date,
  { mealTimes = API_TIMES, held = false } = {},
) {
  jest.setSystemTime(time);
  // Its own log: a second render in one case waits for its own answer.
  const log = operationLog();
  const view = renderHookWithApollo(() => useMealIsOver(), {
    links: [log.link],
    operationMocks: [
      recordMock(MealTimesDocument, {
        data: { me: { id: 'user-1', mealTimes } },
        held,
      }).mock,
    ],
  });
  if (!held) await log.landed(MealTimesDocument);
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
    expect(await overAt(at(10, 30))).toEqual([MealType.Breakfast]);
    expect(await overAt(at(12, 30))).toEqual([
      MealType.Breakfast,
      MealType.Brunch,
    ]);
    // A snack has no time of its own: dinner, later in the day, ends it.
    expect(await overAt(at(18, 30))).toEqual([
      MealType.Breakfast,
      MealType.Brunch,
      MealType.Lunch,
      MealType.Snack,
    ]);
  });

  it('keeps dinner and dessert to the end of the day', async () => {
    const over = await overAt(at(23, 59));

    expect(over).not.toContain(MealType.Dinner);
    expect(over).not.toContain(MealType.Dessert);
  });

  it('follows the times the API states', async () => {
    const lateLunch = API_TIMES.map(entry =>
      entry.mealType === MealType.Lunch ? { ...entry, time: '14:00' } : entry,
    );

    expect(await overAt(at(13), lateLunch)).toEqual([MealType.Breakfast]);
    expect(await overAt(at(14), lateLunch)).toEqual([
      MealType.Breakfast,
      MealType.Brunch,
    ]);
  });

  it('reads the clock again when the app returns to the foreground', async () => {
    const { result } = await renderAt(at(9));
    expect(result.current(MealType.Breakfast)).toBe(false);

    act(() => memoryLifecycle().moveTo('background'));
    jest.setSystemTime(at(13));
    act(() => memoryLifecycle().moveTo('active'));

    expect(result.current(MealType.Breakfast)).toBe(true);
  });
});
