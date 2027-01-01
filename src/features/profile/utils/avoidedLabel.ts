import type { TranslateFn } from '#i18n';
import type { RestrictionSeverity } from '#entities/account/domain/dietaryRestriction';
import { restrictionLabelKey } from '#domain/dietary';
import type { Avoided } from '#features/profile/domain/dietaryAnswers';

/** A food avoided by name, with its reason where that is stricter than a preference. */
export const avoidedLabel = (
  t: TranslateFn<'profile'>,
  name: string,
  severity: RestrictionSeverity,
): string =>
  severity === 'ALLERGY'
    ? t('dietaryProfile.avoidAllergy', { name })
    : severity === 'INTOLERANCE'
    ? t('dietaryProfile.avoidIntolerance', { name })
    : name;

/** Everything avoided, allergens first, each as its chip reads. */
export const avoidedLabels = (
  t: TranslateFn<'profile'>,
  { allergens, foods }: Avoided,
): string[] => [
  ...allergens.map(({ value, severity }) =>
    avoidedLabel(t, t(restrictionLabelKey({ intolerance: value })), severity),
  ),
  ...foods.map(({ name, severity }) => avoidedLabel(t, name, severity)),
];
