import React from 'react';
import type { BadgeContent } from '#components/atoms/Badge';
import { StatusLine, type StatusTone } from '#components/atoms/StatusLine';
import { Text } from '#components/atoms/Text';
import { useTextEnlarged } from '#hooks/ui/useTextEnlarged';
import { rowType } from '#theme/foundations/type';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';

/** The one thing a recipe's row says besides its facts and counts. */
export interface RowStatus {
  readonly text: string;
  readonly tone: StatusTone;
}

interface RecipeRowLinesProps {
  status: RowStatus;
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
  status?: RowStatus;
  badge?: BadgeContent;
}

/**
 * A recipe's text as `ItemCard` takes it: its facts, under its status where it
 * has one, read aloud in that order.
 */
export const recipeRowText = ({
  title,
  subtitle,
  status,
  badge,
}: RecipeRowContent): {
  subtitle: React.ReactNode;
  accessibilityLabel?: string;
} => ({
  subtitle: status ? (
    <RecipeRowLines status={status} facts={subtitle} />
  ) : (
    subtitle
  ),
  ...((status ?? badge) && {
    accessibilityLabel: accessibilityLabelOf(
      title,
      status?.text,
      subtitle,
      badge?.text,
    ),
  }),
});
