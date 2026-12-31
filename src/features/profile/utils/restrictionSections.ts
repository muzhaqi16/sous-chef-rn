import type { Diet } from '#domain/diet';
import {
  CONSTRAINT_DIET_OPTIONS,
  HEALTH_GOAL_OPTIONS,
  INTOLERANCE_OPTIONS,
  LIFESTYLE_DIET_OPTIONS,
  isLifestyleDiet,
  restrictionLabelKey,
  type DietaryOption,
} from '#domain/dietary';
import type { TranslateFn } from '#i18n';
import type { ShownRestriction } from '#features/profile/hooks/useDietaryProfile';
import { avoidedLabel } from '#features/profile/utils/avoidedLabel';

/** What the profile's sections read of a restriction. */
export type SectionRestriction = Pick<
  ShownRestriction,
  'id' | 'diet' | 'intolerance' | 'healthGoal' | 'item' | 'severity'
>;

const holdsLifestyleDiet = ({ diet }: SectionRestriction) =>
  diet !== null && isLifestyleDiet(diet);

const holdsConstraint = ({ diet }: SectionRestriction) =>
  diet !== null && !isLifestyleDiet(diet);

/** The diets held one per group, which the diet sheet starts from. */
export const lifestyleDietsOf = (
  restrictions: readonly SectionRestriction[],
): Diet[] =>
  restrictions
    .filter(holdsLifestyleDiet)
    .flatMap(({ diet }) => (diet ? [diet] : []));

/** What a new pick of diets adds, and the rows of those it drops. */
export const dietChanges = (
  restrictions: readonly SectionRestriction[],
  picked: readonly Diet[],
): { added: Diet[]; removedIds: string[] } => {
  const held = lifestyleDietsOf(restrictions);
  return {
    added: picked.filter(diet => !held.includes(diet)),
    removedIds: restrictions
      .filter(holdsLifestyleDiet)
      .flatMap(({ id, diet }) => (diet && !picked.includes(diet) ? [id] : [])),
  };
};

/**
 * A person's restrictions under the profile's five headings, and what each may
 * still add. The diet sheet offers every diet, as a pick there may replace one;
 * the others leave out what is held.
 */
export function restrictionSections(
  restrictions: readonly SectionRestriction[],
  t: TranslateFn<'profile'>,
) {
  const named = (rows: readonly SectionRestriction[]) =>
    rows.map(row => ({ id: row.id, label: t(restrictionLabelKey(row)) }));
  const offered = <T extends string>(options: readonly DietaryOption<T>[]) =>
    options.map(({ value, labelKey }) => ({ id: value, label: t(labelKey) }));

  const avoided = restrictions.flatMap(({ id, item, severity }) =>
    item ? [{ id, item, severity }] : [],
  );

  return {
    diet: {
      held: named(restrictions.filter(holdsLifestyleDiet)),
      offered: offered(LIFESTYLE_DIET_OPTIONS),
    },
    constraint: {
      held: named(restrictions.filter(holdsConstraint)),
      offered: offered(
        CONSTRAINT_DIET_OPTIONS.filter(
          ({ value }) => !restrictions.some(({ diet }) => diet === value),
        ),
      ),
    },
    intolerance: {
      // An allergen or avoided food says how strict it is: the profile is where
      // the person checks what onboarding and the avoid sheet saved.
      held: restrictions
        .filter(({ intolerance }) => intolerance)
        .map(row => ({
          id: row.id,
          label: avoidedLabel(t, t(restrictionLabelKey(row)), row.severity),
        })),
      offered: offered(
        INTOLERANCE_OPTIONS.filter(
          ({ value }) =>
            !restrictions.some(({ intolerance }) => intolerance === value),
        ),
      ),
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
      held: avoided.map(({ id, item, severity }) => ({
        id,
        label: avoidedLabel(t, item.name, severity),
      })),
      /** Why each food is avoided, by the food's id. */
      reasons: new Map(
        avoided.map(({ item, severity }) => [item.id, severity]),
      ),
    },
  };
}
