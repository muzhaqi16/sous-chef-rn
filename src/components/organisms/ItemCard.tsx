import React from 'react';
import { SwipeableItem } from '#components/organisms/SwipeableItem/SwipeableItem';
import type {
  SwipeAction,
  SwipeableRef,
} from '#components/organisms/SwipeableItem/types';
import { ListItem } from '../molecules/ListItem';
import type { BadgeContent } from '#components/atoms/Badge';
import { RowCard, type RowCardProps } from '#components/atoms/RowCard';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';

/**
 * The standard title/subtitle/badge row. {@link BaseItemCard} is the
 * slot-flexible one.
 */
interface ItemCardProps {
  id: string;
  title: string;
  subtitle?: string | React.ReactNode;
  /** A smaller, quieter line under the subtitle. */
  note?: string;
  onPress?: () => void;
  /** Revealed by swiping right. */
  leftActions?: SwipeAction[];
  /** Revealed by swiping left. */
  rightActions?: SwipeAction[];
  onSwipeableWillOpen?: (ref: SwipeableRef) => void;
  badge?: BadgeContent;
  rightElement?: React.ReactNode;
  leftElement?: React.ReactNode; // Optional left element for image or icon
  /** Controls after the row's text, each its own element beside the press. */
  trailingActions?: React.ReactNode;
  /** The row's spoken label, when `rightElement` shows text: title, subtitle, note and badge otherwise. */
  accessibilityLabel?: string;
  measure?: RowCardProps['measure'];
  testID?: string;
}

/**
 * The swipe-and-slide variant, split out so its per-row shared values,
 * `Animated.View` and `SwipeableItem` mount ONLY for rows that have actions —
 * a read-only screen would otherwise spin up ~17 unused handlers on first paint.
 */
const SwipeableItemCard: React.FC<ItemCardProps> = ({
  id,
  title,
  subtitle,
  note,
  onPress,
  leftActions,
  rightActions,
  onSwipeableWillOpen,
  badge,
  rightElement,
  leftElement,
  trailingActions,
  accessibilityLabel,
  measure,
  testID,
}) => {
  return (
    <RowCard measure={measure}>
      <SwipeableItem
        itemId={id}
        accessibilityLabel={
          accessibilityLabel ??
          accessibilityLabelOf(
            title,
            typeof subtitle === 'string' ? subtitle : undefined,
            note,
            badge?.text,
          )
        }
        onPress={onPress}
        leftActions={leftActions}
        rightActions={rightActions}
        onSwipeableWillOpen={onSwipeableWillOpen}
        testIDPrefix={testID}
      >
        {press => (
          <ListItem
            swipe={press}
            title={title}
            subtitle={subtitle}
            note={note}
            badge={badge}
            rightElement={rightElement}
            leftElement={leftElement}
            trailingActions={trailingActions}
          />
        )}
      </SwipeableItem>
    </RowCard>
  );
};

const ItemCardComponent: React.FC<ItemCardProps> = props => {
  const {
    title,
    subtitle,
    note,
    onPress,
    leftActions,
    rightActions,
    badge,
    rightElement,
    leftElement,
    trailingActions,
    accessibilityLabel,
    measure,
    testID,
  } = props;

  const hasSwipeActions = !!leftActions?.length || !!rightActions?.length;

  // A row with no swipe actions can never slide, so skip the reanimated machinery
  // and the `Animated.View` wrapper entirely.
  if (!hasSwipeActions) {
    return (
      <RowCard measure={measure} testID={testID}>
        <ListItem
          title={title}
          subtitle={subtitle}
          note={note}
          onPress={onPress}
          badge={badge}
          rightElement={rightElement}
          leftElement={leftElement}
          trailingActions={trailingActions}
          accessibilityLabel={accessibilityLabel}
        />
      </RowCard>
    );
  }

  return <SwipeableItemCard {...props} />;
};

export const ItemCard = ItemCardComponent;
