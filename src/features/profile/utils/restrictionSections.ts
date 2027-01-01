import {
  DIET_OPTIONS,
  HEALTH_GOAL_OPTIONS,
  restrictionLabel,
  restrictionLabelKey,
  type DietaryOption,
} from '#domain/dietary';
import type { TranslateFn } from '#i18n';
import {
  avoidedIn,
  type Avoided,
} from '#features/profile/domain/dietaryAnswers';
import type { ShownRestriction } from '#features/profile/hooks/useDietaryProfile';
import { avoidedLabel } from '#features/profile/utils/avoidedLabel';

/** What the profile's sections read of a restriction. */
export type SectionRestriction = Pick<
  ShownRestriction,
  'id' | 'diet' | 'intolerance' | 'healthGoal' | 'item' | 'severity'
>;

/**
 * A person's restrictions under the profile's three headings, and what their
 * sheets start from. The diet sheet offers every diet, as a pick there may
 * replace one; the goals leave out what is held.
 */
export function restrictionSections(
  restrictions: readonly SectionRestriction[],
  t: TranslateFn<'profile'>,
) {
  const named = (rows: readonly SectionRestriction[]) =>
    rows.map(row => ({ id: row.id, label: t(restrictionLabelKey(row)) }));
  const offered = <T extends string>(options: readonly DietaryOption<T>[]) =>
    options.map(({ value, labelKey }) => ({ id: value, label: t(labelKey) }));
  const avoided: Avoided = avoidedIn(restrictions);
  const diets = restrictions.filter(({ diet }) => diet);

  return {
    diet: {
      held: named(diets),
      offered: offered(DIET_OPTIONS),
      picked: diets.flatMap(({ diet }) => diet ?? []),
      shown: diets,
    },
    goal: {
      held: named(restrictions.filter(({ healthGoal }) => healthGoal)),
      offered: offered(
        HEALTH_GOAL_OPTIONS.filter(
          ({ value }) =>
            !restrictions.some(({ healthGoal }) => healthGoal === value),
        ),
      ),
    },
    avoid: {
      // Each says how strict it is: the profile is where the person checks
      // what onboarding and the sheet saved.
      held: [
        ...restrictions.filter(({ intolerance }) => intolerance),
        ...restrictions.filter(({ item }) => item),
      ].map(row => ({
        id: row.id,
        label: avoidedLabel(t, restrictionLabel(row, t), row.severity),
      })),
      avoided,
    },
  };
}
