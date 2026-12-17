import type React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import type {
  SwipeableRef,
  SwipeAction,
} from '#components/organisms/SwipeableItem/types';

export interface BaseItemCardProps {
  /** What a screen reader says for the row; the slots carry no text of their own to it. */
  accessibilityLabel: string;
  /** Left element (image, emoji, icon). */
  leftElement?: React.ReactNode;
  children?: React.ReactNode;
  /** After the content, inside the row's press: nothing that presses. */
  rightElement?: React.ReactNode;
  /** Controls after the content, each its own element beside the press. */
  trailingActions?: React.ReactNode;

  containerStyle?: StyleProp<ViewStyle>;

  onPress?: () => void;

  // Descriptors, not named handlers: which verbs a row offers is the caller's.
  /** Revealed by swiping right. */
  leftActions?: SwipeAction[];
  /** Revealed by swiping left. */
  rightActions?: SwipeAction[];

  onSwipeableWillOpen?: (ref: SwipeableRef) => void;
  onSwipeableClose?: () => void;

  /** Left swipe threshold, px. */
  leftThreshold?: number;
  /** Right swipe threshold, px. */
  rightThreshold?: number;

  /** Drives the FlashList recycling reset. */
  itemId?: string;

  testID?: string;
}

export interface CardLeftSlotProps {
  imageUrl?: string | null;
  testID?: string;
}

export interface CardContentProps {
  title: string;
  subtitle?: string | React.ReactNode;
  /** Drives strikethrough styling. */
  isPurchased?: boolean;
  titleStyle?: StyleProp<ViewStyle>;
}

export interface CardRightSlotProps {
  /**
   * testID for the PRIMARY value — the item's quantity, which a parsing test
   * must read back without going through locale-dependent text.
   */
  testID?: string;
  primary?: string;
  secondary?: string;
}
