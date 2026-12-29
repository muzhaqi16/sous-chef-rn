import { EMPTY_LEVEL, FULL_LEVEL, PART_LEVELS } from '#domain/partLevels';
import {
  contentsAtLevel,
  type OpenPackage,
} from '#entities/pantryItem/domain/openPackage';
import { translateIn } from '#i18n';
import {
  formatQuantityAsFraction,
  formatQuantityDisplay,
  type ShownUnit,
} from '#utils/formatQuantity';

const t = translateIn('pantry');

/** A level as it is said: "About 1/2 left, 32 fl oz", the amount where a size is known. */
export function packageLevelWords(
  open: OpenPackage,
  level: number,
  sizeUnit: ShownUnit | null,
): string {
  const words = levelWords(level);
  const contents = contentsAtLevel(open, level);
  return contents === null || !sizeUnit || level === EMPTY_LEVEL
    ? words
    : t('packageLevel.withAmount', {
        level: words,
        amount: formatQuantityDisplay(contents, sizeUnit),
      });
}

const levelWords = (level: number): string => {
  if (level === EMPTY_LEVEL) return t('packageLevel.empty');
  if (level === FULL_LEVEL) return t('packageLevel.full');
  return t('packageLevel.about', {
    fraction: formatQuantityAsFraction(PART_LEVELS[level] ?? 0),
  });
};
