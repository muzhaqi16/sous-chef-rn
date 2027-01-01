import React from 'react';
import type { ViewStyle } from 'react-native';
import Animated, {
  type CSSTransitionProperties,
} from 'react-native-reanimated';
import { Icon, type IconTone, type IconSizeName } from '#components/atoms/Icon';
import { useMotionEnabled } from '#hooks/animations/useMotionEnabled';
import { motion } from '#theme/motion';

/** Where a press sends what it opens, and back. */
const POINTS: Record<
  'below' | 'right',
  Record<'closed' | 'open', ViewStyle>
> = {
  below: {
    closed: { transform: [{ rotate: '0deg' }] },
    open: { transform: [{ rotate: '180deg' }] },
  },
  right: {
    closed: { transform: [{ rotate: '-90deg' }] },
    open: { transform: [{ rotate: '90deg' }] },
  },
};

const TURN: CSSTransitionProperties = {
  transitionProperty: 'transform',
  transitionDuration: motion.timing.STANDARD,
  transitionTimingFunction: motion.cssEasing.standard,
};

interface ExpandChevronProps {
  expanded: boolean;
  /** The side it opens on. Default `below`. */
  opens?: keyof typeof POINTS;
  size?: IconSizeName;
  /** Default `textSecondary`. */
  tone?: IconTone;
}

/** A chevron that points where it opens, and turns to point back while open. */
export const ExpandChevron: React.FC<ExpandChevronProps> = ({
  expanded,
  opens = 'below',
  size = 'sm',
  tone = 'textSecondary',
}) => {
  // Reanimated's CSS transitions ignore reduce motion.
  const motionEnabled = useMotionEnabled();
  return (
    <Animated.View
      style={[
        POINTS[opens][expanded ? 'open' : 'closed'],
        motionEnabled ? TURN : null,
      ]}
    >
      <Icon name="chevron-down" size={size} tone={tone} />
    </Animated.View>
  );
};
