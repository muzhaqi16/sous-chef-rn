import type { DietaryProfile } from '#entities/account/domain/account';

/** Whether any daily target is set; one cleared or at zero is none. */
export const hasMacroTarget = ({
  calorieTarget,
  proteinTarget,
  carbsTarget,
  fatTarget,
}: Pick<
  DietaryProfile,
  'calorieTarget' | 'proteinTarget' | 'carbsTarget' | 'fatTarget'
>): boolean =>
  [calorieTarget, proteinTarget, carbsTarget, fatTarget].some(
    target => !!target,
  );
