import type { ReadingSystem } from '#domain/measure';
import {
  storeBranchLabel,
  storeChoiceName,
  type FoundOption,
} from '#domain/stores';
import type { Translate } from '#i18n/types';
import { formatDistance } from '#utils/formatters/number';

/** What a store's row reads: its name, then its branch and distance. */
export const describeStoreOption = (
  option: FoundOption,
  t: Translate<'common'>,
  readingSystem: ReadingSystem,
): { title: string; subtitle: string | undefined } => {
  const parts = [
    storeBranchLabel(option, t),
    option.distanceKm === null
      ? undefined
      : formatDistance(option.distanceKm, readingSystem, t),
  ].filter(part => part !== undefined);
  return {
    title:
      'place' in option.choice
        ? option.choice.place.name
        : storeChoiceName(option.choice, t),
    subtitle: parts.length > 0 ? parts.join(' · ') : undefined,
  };
};
