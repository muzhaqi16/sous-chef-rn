import type { HouseholdCheck } from '#domain/dietary';

/**
 * What the ingredients' alerts leave to say of a recipe: the check could not
 * run, or it ran and the recipe breaks a restriction as a whole or its answer
 * is from earlier.
 */
export type DietaryNote =
  | { readonly kind: 'notRun'; readonly check: 'unchecked' | 'failed' }
  | {
      readonly kind: 'answered';
      readonly breaksDiet: boolean;
      readonly isStale: boolean;
    };

/** Null for nothing to say, which never means the recipe is safe. */
export function dietaryNote({
  check,
  flagged,
  breaksDiet,
  restrictionsApply,
  withoutAccount,
}: {
  check: HouseholdCheck;
  /** An ingredient shows an alert, which an earlier answer may have overtaken. */
  flagged: boolean;
  /** The recipe breaks a restriction, and no ingredient shows which. */
  breaksDiet: boolean;
  /** Whether a restriction can alert, so a stale empty answer is worth noting. */
  restrictionsApply: boolean;
  withoutAccount: boolean;
}): DietaryNote | null {
  // With nothing to check for, an account would add nothing to say here.
  if (withoutAccount && !restrictionsApply) return null;
  if (check === 'unchecked' || check === 'failed') {
    return { kind: 'notRun', check };
  }
  const isStale = check === 'stale' && (flagged || restrictionsApply);
  return isStale || breaksDiet
    ? { kind: 'answered', breaksDiet, isStale }
    : null;
}
