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
  subtitle: string | React.ReactNode;
  onPress: () => void;
  /** Revealed by swiping right. */
  leftActions?: SwipeAction[];
  /** Revealed by swiping left. */
  rightActions?: SwipeAction[];
  onSwipeableWillOpen?: (ref: SwipeableRef) => void;
  badge?: BadgeContent;
  rightElement?: React.ReactNode;
  leftElement?: React.ReactNode; // Optional left element for image or icon
  /** The row's spoken label, when `rightElement` shows text: title, subtitle and badge otherwise. */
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
  onPress,
  leftActions,
  rightActions,
  onSwipeableWillOpen,
  badge,
  rightElement,
  leftElement,
  accessibilityLabel,
  measure,
  testID,
}) => {
  return (
    <RowCard measure={measure} testID={testID}>
      <SwipeableItem
        itemId={id}
        accessibilityLabel={
          accessibilityLabel ??
          accessibilityLabelOf(
            title,
            typeof subtitle === 'string' ? subtitle : undefined,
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
            badge={badge}
            rightElement={rightElement}
            leftElement={leftElement}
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
    onPress,
    leftActions,
    rightActions,
    badge,
    rightElement,
    leftElement,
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
          onPress={onPress}
          badge={badge}
          rightElement={rightElement}
          leftElement={leftElement}
          accessibilityLabel={accessibilityLabel}
        />
      </RowCard>
    );
  }

  return <SwipeableItemCard {...props} />;
};

export const ItemCard = ItemCardComponent;
