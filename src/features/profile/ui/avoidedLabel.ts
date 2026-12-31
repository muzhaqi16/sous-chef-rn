import type { TranslateFn } from '#i18n';
import type { RestrictionSeverity } from '#entities/account/domain/dietaryRestriction';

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
