import type { TranslateFn } from '#i18n';
import { cappedNames } from '#utils/cappedNames';

/** What a cook left undeducted, and whether one cause covers all of it. */
export interface SkippedDeductions {
  count: number;
  names: string[];
  allUnitConversion: boolean;
}

/**
 * What a cook left undeducted, as the person is told it: the lines by name, and
 * the cause when one accounts for all of them. The count where no name is known.
 */
export const skippedCopy = (
  t: TranslateFn<'recipes'>,
  { count, names, allUnitConversion }: SkippedDeductions,
): string => {
  if (names.length === 0) {
    return t(
      allUnitConversion
        ? 'recipes.markedCookedSkippedUnit'
        : 'recipes.markedCookedSkipped',
      { count },
    );
  }
  const { shown, remainder } = cappedNames(names, count);
  if (remainder > 0) {
    return t(
      allUnitConversion
        ? 'recipes.markedCookedSkippedUnitNamesMore'
        : 'recipes.markedCookedSkippedNamesMore',
      { names: shown, count: remainder },
    );
  }
  return t(
    allUnitConversion
      ? 'recipes.markedCookedSkippedUnitNames'
      : 'recipes.markedCookedSkippedNames',
    { names: shown, count },
  );
};
