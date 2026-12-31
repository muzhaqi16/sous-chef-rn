import type { BadgeContent, BadgeLine } from '#components/atoms/Badge';
import type { CardCounts } from '#features/recipes/utils/recipeCardText';
import type { CardMark } from '#features/recipes/utils/recipeDisplayItems';

/** Held out of all, then what is needed, where anything is. */
function countsBadge({ have, need, spoken }: CardCounts): BadgeContent {
  // Wholly green only once everything is held; else what is held stands out.
  const held =
    need === 0
      ? { text: `${have}/${have}` }
      : { text: String(have), of: String(have + need) };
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

/** A recipe's counts or mark as its row's badge; one with neither has none. */
export function recipeBadge({
  counts,
  mark,
}: {
  counts?: CardCounts;
  mark?: CardMark;
}): BadgeContent | undefined {
  if (counts) return countsBadge(counts);
  if (!mark) return undefined;
  return mark.kind === 'saved'
    ? { text: mark.text, variant: 'success' }
    : { text: mark.text };
}
