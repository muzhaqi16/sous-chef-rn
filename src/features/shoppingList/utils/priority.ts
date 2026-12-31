// An option's index IS its rank (`linePriority.ts` maps a rank to the API's
// value), so the add screen, the in-sheet step and the detail cannot drift.

import type { TranslationKey } from '#i18n';
import type { Translate } from '#i18n/types';

const optionIds = <T extends string>(...ids: T[]): readonly T[] => ids;

/** SegmentedControl option ids, low → high. Option ids, not i18n keys. */
export const PRIORITY_OPTIONS = optionIds('low', 'medium', 'high');

type PriorityOption = (typeof PRIORITY_OPTIONS)[number];

export const priorityValueOf = (option: PriorityOption): number =>
  PRIORITY_OPTIONS.indexOf(option);

/** `undefined` for an integer outside the option list. */
export const priorityOptionOf = (value: number): PriorityOption | undefined =>
  PRIORITY_OPTIONS[value];

const PRIORITY_LABEL_KEYS: Record<
  PriorityOption,
  TranslationKey<'shoppingList'>
> = {
  low: 'shoppingListScreens.priorityLow',
  medium: 'recipes.difficultyLabel.MEDIUM',
  high: 'shoppingListScreens.priorityHigh',
};

export const priorityLabelKey = (
  option: PriorityOption,
): TranslationKey<'shoppingList'> => PRIORITY_LABEL_KEYS[option];

/** A stored priority in words; null for one no option has. */
export function priorityText(
  value: number,
  t: Translate<'shoppingList'>,
): string | null {
  const option = priorityOptionOf(value);
  return option ? t(PRIORITY_LABEL_KEYS[option]) : null;
}
