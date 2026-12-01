import { act, renderHook } from '@testing-library/react-native';
import { memoryLifecycle } from '#/test-utils/memoryPlatform';
import { MealType } from '#graphql/generated/schemaTypes';
import { useMealIsOver } from '../useMealIsOver';

const at = (hours: number, minutes = 0) =>
  new Date(2026, 11, 1, hours, minutes);

const overAt = (time: Date) => {
  jest.setSystemTime(time);
  const { result } = renderHook(() => useMealIsOver());
  return Object.values(MealType).filter(type => result.current(type));
};

describe('useMealIsOver', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('holds every meal before the day starts', () => {
    expect(overAt(at(0, 48))).toEqual([]);
  });

  it('ends each meal when the next main meal is due', () => {
    expect(overAt(at(10, 29))).toEqual([]);
    expect(overAt(at(10, 30))).toEqual([MealType.Breakfast]);
    expect(overAt(at(12, 30))).toEqual([MealType.Breakfast, MealType.Brunch]);
    expect(overAt(at(18, 30)).sort()).toEqual(
      [
        MealType.Breakfast,
        MealType.Brunch,
        MealType.Lunch,
        MealType.Snack,
      ].sort(),
    );
  });

  it('keeps dinner and dessert to the end of the day', () => {
    const over = overAt(at(23, 59));
    expect(over).not.toContain(MealType.Dinner);
    expect(over).not.toContain(MealType.Dessert);
  });

  it('reads the clock again when the app returns to the foreground', () => {
    jest.setSystemTime(at(9));
    const { result } = renderHook(() => useMealIsOver());
    expect(result.current(MealType.Breakfast)).toBe(false);

    act(() => memoryLifecycle().moveTo('background'));
    jest.setSystemTime(at(13));
    act(() => memoryLifecycle().moveTo('active'));

    expect(result.current(MealType.Breakfast)).toBe(true);
  });
});
