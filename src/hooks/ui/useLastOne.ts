import { useState } from 'react';
import { lastOneOf, PART_LEVELS } from '#domain/partLevels';
import { toWholeOnes } from '#domain/wholeOnes';
import { formatQuantityForInput } from '#utils/formatQuantity';
import { parseFractionalInput } from '#utils/fractionUtils';

/**
 * The last one of an amount, for the slider that sets it: 1 1/2 is two, the
 * last at ½. The one slid stays the one shown, so emptied it leaves 1 and reads
 * empty, rather than as the full one before it. It stops at a whole `wholeOne`
 * of what is never split: 1/6 of a dozen eggs, not 1/8.
 */
export function useLastOne(
  value: string,
  onChange: (value: string) => void,
  wholeOne: number | null = null,
) {
  const [slid, setSlid] = useState<{
    value: string;
    others: number;
    level: number;
  } | null>(null);
  const { others, level } =
    slid?.value === value ? slid : lastOneOf(parseFractionalInput(value) ?? 0);
  return {
    /** The whole ones before it. */
    others,
    level,
    onChange: (next: number) => {
      const picked = others + (PART_LEVELS[next] ?? 0);
      const left = formatQuantityForInput(
        wholeOne === null ? picked : toWholeOnes(picked, wholeOne),
      );
      setSlid({ value: left, others, level: next });
      onChange(left);
    },
  };
}
