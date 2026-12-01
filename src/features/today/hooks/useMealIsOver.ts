import { useSyncExternalStore } from 'react';
import { MealType } from '#graphql/generated/schemaTypes';
import { requirePlatform } from '#platform/install';

const at = (hours: number, minutes: number) => hours * 60 + minutes;

// A meal is over once the next main meal is due, at the API's cooking-reminder
// times (`mealTimes.ts`), which the schema does not carry.
const OVER_AT: Record<MealType, number | null> = {
  [MealType.Breakfast]: at(10, 30),
  [MealType.Brunch]: at(12, 30),
  [MealType.Lunch]: at(18, 30),
  [MealType.Snack]: at(18, 30),
  [MealType.Dinner]: null,
  [MealType.Dessert]: null,
};

const subscribe = (onChange: () => void) =>
  requirePlatform('appLifecycle').subscribe(state => {
    if (state === 'active') onChange();
  });

const minuteOfDay = () => {
  const now = new Date();
  return at(now.getHours(), now.getMinutes());
};

/**
 * Whether a meal's part of the day has passed on the phone's clock. The clock
 * is read on each render and on return to the app, never on a timer.
 */
export function useMealIsOver() {
  const minute = useSyncExternalStore(subscribe, minuteOfDay);
  return (mealType: MealType) => {
    const overAt = OVER_AT[mealType];
    return overAt !== null && minute >= overAt;
  };
}
