/**
 * The days a template covers: its declared length, or up to its last meal when
 * one falls past it. The API derives it the same way and stores no span.
 */
export function templateSpan(
  durationDays: number,
  meals: readonly { dayOffset: number }[],
): number {
  return meals.reduce(
    (span, meal) => Math.max(span, meal.dayOffset + 1),
    durationDays,
  );
}
