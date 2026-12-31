import React from 'react';
import type { BadgeContent } from '#components/atoms/Badge';
import { StatusLine } from '#components/atoms/StatusLine';
import { Text } from '#components/atoms/Text';
import { useTextEnlarged } from '#hooks/ui/useTextEnlarged';
import { rowType } from '#theme/foundations/type';
import type {
  CardCounts,
  CardStatus,
} from '#features/recipes/utils/recipeCardText';
import type { CardMark } from '#features/recipes/utils/recipeDisplayItems';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';
import { recipeBadge } from './recipeBadge';

interface RecipeRowLinesProps {
  status: CardStatus;
  facts: string;
}

const RecipeRowLines: React.FC<RecipeRowLinesProps> = ({ status, facts }) => {
  // Enlarged text takes a second line rather than cutting the facts.
  const enlarged = useTextEnlarged();
  return (
    <>
      <StatusLine tone={status.tone}>{status.text}</StatusLine>
      {facts ? (
        <Text
          role={rowType.subtitle}
          tone="secondary"
          numberOfLines={enlarged ? 2 : 1}
        >
          {facts}
        </Text>
      ) : null}
    </>
  );
};

interface RecipeRowContent {
  title: string;
  /** Its time, servings and the like, on one line. */
  subtitle: string;
  status?: CardStatus;
  counts?: CardCounts;
  mark?: CardMark;
}

/**
 * A recipe's card as `ItemCard` takes it: its badge, and its facts under its
 * status where it has one, read aloud in that order.
 */
export const recipeRowText = ({
  title,
  subtitle,
  status,
  counts,
  mark,
}: RecipeRowContent): {
  subtitle: React.ReactNode;
  badge?: BadgeContent;
  accessibilityLabel?: string;
} => {
  const badge = recipeBadge({ counts, mark });
  return {
    subtitle: status ? (
      <RecipeRowLines status={status} facts={subtitle} />
    ) : (
      subtitle
    ),
    badge,
    ...((status ?? badge) && {
      accessibilityLabel: accessibilityLabelOf(
        title,
        status?.text,
        subtitle,
        badge?.text,
      ),
    }),
  };
};
