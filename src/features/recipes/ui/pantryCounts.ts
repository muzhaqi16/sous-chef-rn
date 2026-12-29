import type { BadgeContent, BadgeLine } from '#components/atoms/Badge';

/** A recipe's ingredients against the pantry. */
export interface PantryCounts {
  readonly have: number;
  readonly need: number;
}

/**
 * The counts as a row's badge: held out of all, then what is needed, where
 * anything is. `spoken` is its words; a recipe with nothing to count has none.
 */
export function pantryCountBadge(
  { have, need }: PantryCounts,
  spoken: string,
): BadgeContent | undefined {
  const total = have + need;
  if (total === 0) return undefined;
  // Wholly green only once everything is held; else what is held stands out.
  const held =
    need === 0
      ? { text: `${have}/${total}` }
      : { text: String(have), of: String(total) };
  const lines: BadgeLine[] = [
    {
      icon: 'checkmark-circle',
      ...held,
      variant: have > 0 ? 'success' : 'neutral',
    },
  ];
  if (need > 0) {
    lines.push({
      icon: 'cart-outline',
      text: String(need),
      variant: 'warning',
    });
  }
  return { text: spoken, lines };
}
