import { useState } from 'react';
import { lastOneOf, PART_LEVELS } from '#domain/partLevels';
import { formatQuantityForInput } from '#utils/formatQuantity';
import { parseFractionalInput } from '#utils/fractionUtils';

/**
 * The last one of an amount, for the slider that sets it: 1 1/2 is two, the
 * last at ½. The one slid stays the one shown, so emptied it leaves 1 and reads
 * empty, rather than as the full one before it.
 */
export function useLastOne(value: string, onChange: (value: string) => void) {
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
      const left = formatQuantityForInput(others + (PART_LEVELS[next] ?? 0));
      setSlid({ value: left, others, level: next });
      onChange(left);
    },
  };
}
