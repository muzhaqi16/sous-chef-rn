import { useSyncExternalStore } from 'react';
import { useQuery } from '@apollo/client/react';
import { MEAL_TYPE_ORDER } from '#domain/mealTypeOrder';
import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { requirePlatform } from '#platform/install';
import { MealTimesDocument } from './useMealIsOver.generated';

const subscribe = (onChange: () => void) =>
  requirePlatform('appLifecycle').subscribe(state => {
    if (state === 'active') onChange();
  });

const minuteOfDay = () => {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
};

/** "18:30" as minutes since midnight; null for no time, or one it cannot read. */
const minutesOf = (time: string | null) => {
  const match = /^(\d{2}):(\d{2})$/.exec(time ?? '');
  if (!match) return null;
  const [, hours, minutes] = match;
  return Number(hours) * 60 + Number(minutes);
};

/** The meals with a time, and those whose time has come on the phone's clock. */
function useMealClock() {
  const minute = useSyncExternalStore(subscribe, minuteOfDay);
  const { data, error } = useQuery(MealTimesDocument);
  useApolloErrorLogger(MealTimesDocument, error);

  const timed = (data?.me?.mealTimes ?? []).flatMap(({ mealType, time }) => {
    const at = minutesOf(time);
    return at === null ? [] : [{ mealType, at }];
  });
  const due = new Set(
    timed.filter(({ at }) => minute >= at).map(({ mealType }) => mealType),
  );
  const isOver = (mealType: MealType) =>
    MEAL_TYPE_ORDER.slice(MEAL_TYPE_ORDER.indexOf(mealType) + 1).some(later =>
      due.has(later),
    );
  return { timed: new Set(timed.map(({ mealType }) => mealType)), isOver };
}

/**
 * Whether a meal's part of the day has passed: a meal later in the day is due
 * on the phone's clock. Until the times are read, none has. The clock is read
 * on each render and on return to the app, never on a timer.
 */
export function useMealIsOver() {
  return useMealClock().isOver;
}

/**
 * The meal whose part of the day it is: the first with a time that no later
 * meal has ended. Null until the times are read.
 */
export function useMealTypeNow(): MealType | null {
  const { timed, isOver } = useMealClock();
  return (
    MEAL_TYPE_ORDER.find(
      mealType => timed.has(mealType) && !isOver(mealType),
    ) ?? null
  );
}
