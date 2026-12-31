import type { MealType } from '#entities/mealPlan/domain/mealPlan';

/** Where a meal sits in a template, which holds one per day and meal type. */
export interface TemplateSlot {
  readonly dayOffset: number;
  readonly mealType: MealType;
}

/** What became of a meal; `slotTaken` when another holds its day and meal type. */
export type TemplateMealOutcome = 'saved' | 'slotTaken' | 'failed';

export const isSlotTaken = (
  meals: readonly TemplateSlot[],
  { dayOffset, mealType }: TemplateSlot,
): boolean =>
  meals.some(
    meal => meal.dayOffset === dayOffset && meal.mealType === mealType,
  );

/** The same meal type on the first later day that has none. */
export function nextFreeSlot(
  meals: readonly TemplateSlot[],
  { dayOffset, mealType }: TemplateSlot,
): TemplateSlot {
  let next: TemplateSlot = { dayOffset: dayOffset + 1, mealType };
  while (isSlotTaken(meals, next)) {
    next = { dayOffset: next.dayOffset + 1, mealType };
  }
  return next;
}
