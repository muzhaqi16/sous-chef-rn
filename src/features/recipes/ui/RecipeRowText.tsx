import React from 'react';
import type { BadgeContent } from '#components/atoms/Badge';
import { StatusLine } from '#components/atoms/StatusLine';
import { Text } from '#components/atoms/Text';
import { useTextEnlarged } from '#hooks/ui/useTextEnlarged';
import { rowType } from '#theme/foundations/type';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';
import type { MatchStatus } from './matchStatus';

interface RecipeRowLinesProps {
  match: MatchStatus;
  facts: string;
}

const RecipeRowLines: React.FC<RecipeRowLinesProps> = ({ match, facts }) => {
  // Enlarged text takes a second line rather than cutting the facts.
  const enlarged = useTextEnlarged();
  return (
    <>
      {match.lines.map((line, at) => (
        <StatusLine key={line} tone={at === 0 ? match.tone : 'neutral'}>
          {line}
        </StatusLine>
      ))}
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
  match?: MatchStatus;
  badge?: BadgeContent;
}

/**
 * A recipe's text as `ItemCard` takes it. Where it stands for the pantry sits
 * under its title on lines of its own, and is read aloud in that order.
 */
export const recipeRowText = ({
  title,
  subtitle,
  match,
  badge,
}: RecipeRowContent): {
  subtitle: React.ReactNode;
  accessibilityLabel?: string;
} =>
  match
    ? {
        subtitle: <RecipeRowLines match={match} facts={subtitle} />,
        accessibilityLabel: accessibilityLabelOf(
          title,
          ...match.lines,
          subtitle,
          badge?.text,
        ),
      }
    : { subtitle };
