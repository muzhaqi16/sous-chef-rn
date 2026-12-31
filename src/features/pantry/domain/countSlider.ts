import { EMPTY_LEVEL, FULL_LEVEL } from '#domain/partLevels';
import { toWholeOnes } from '#domain/wholeOnes';
import type {
  CountEntered,
  CountOpening,
  CountUnit,
} from '#entities/pantryItem/domain/countEntry';
import {
  contentsAtLevel,
  sealed,
} from '#entities/pantryItem/domain/openPackage';

/**
 * What a count's slider is over: the last one there is, or the whole amount
 * recorded. Null where a part is no answer, or nothing is recorded.
 */
export function countSliderOver({
  counted,
  recorded,
  wholeOne,
}: Pick<CountOpening, 'counted' | 'recorded' | 'wholeOne'>):
  | 'last'
  | 'all'
  | null {
  switch (counted.by) {
    // Its pieces have their own field.
    case 'portions':
      return null;
    case 'ones':
      return wholeOne === 1 ? null : 'last';
    // One amount has no last one.
    case 'amount':
      return recorded > 0 ? 'all' : null;
  }
}

/** What the one the slider is over holds; null unsized, or with only whole ones held. */
export function heldInLast(
  { counted, insideUnit }: Pick<CountOpening, 'counted' | 'insideUnit'>,
  { count }: Pick<CountEntered, 'count'>,
  { others, level }: { others: number; level: number },
): { held: number; unit: CountUnit } | null {
  if (counted.by !== 'ones' || !count.packages || !insideUnit) return null;
  const { value: size = null } = counted.open.size ?? {};
  const isWhole = level === EMPTY_LEVEL || (level === FULL_LEVEL && others > 0);
  if (size === null || isWhole) return null;
  return { held: (count.packages.part || 1) * size, unit: insideUnit };
}

/** What a package or a stock holds at a level of its slider. */
export function heldAtLevel(
  held: { value: number; step: number },
  level: number,
  wholeOne: number | null,
): number {
  const contents = contentsAtLevel(sealed(held), level) ?? 0;
  return wholeOne === null ? contents : toWholeOnes(contents, wholeOne);
}
