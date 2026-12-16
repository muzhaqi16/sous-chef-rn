import React, { useEffect, useEffectEvent } from 'react';
import type { ViewStyle } from 'react-native';
import Animated, {
  type CSSTransitionProperties,
} from 'react-native-reanimated';
import { SLIDE_PRESETS } from '#constants/animations';
import { useMotionEnabled } from '#hooks/animations/useMotionEnabled';
import { useSlideAnimation } from '#hooks/animations/useSlideAnimation';
import {
  RowPresenceContext,
  rowPresenceOf,
} from '#hooks/animations/useRowPresence';
import { motion } from '#theme/motion';

const ARRIVAL: CSSTransitionProperties = {
  transitionProperty: 'opacity',
  transitionDuration: motion.timing.FAST,
  transitionTimingFunction: motion.cssEasing.gentle,
};
const SHOWN: ViewStyle = { opacity: 1 };
const CLEAR: ViewStyle = { opacity: 0 };

interface PresenceRowProps {
  /** The row's key in its `useRowPresence` list. */
  rowKey: string;
  children: React.ReactNode;
}

/**
 * A row of a `useRowPresence` list, under its `RowPresenceContext`: it slides
 * out while leaving, back when it stops leaving, and fades in once it shows.
 */
export const PresenceRow: React.FC<PresenceRowProps> = ({
  rowKey,
  children,
}) => {
  const presence = RowPresenceContext.useValue();
  const { leaving, direction, hidden } = rowPresenceOf(presence, rowKey);
  const { onLeft } = presence;
  // Reanimated's CSS transitions ignore reduce motion.
  const motionEnabled = useMotionEnabled();
  const { animatedSlideStyle, triggerSlide, resetSlide } = useSlideAnimation({
    itemId: rowKey,
    ...SLIDE_PRESETS.exitWithFade,
  });

  const follow = useEffectEvent((slidingOut: boolean) => {
    if (slidingOut) triggerSlide(direction, () => onLeft(rowKey));
    else resetSlide();
  });
  useEffect(() => {
    follow(leaving);
  }, [leaving]);

  return (
    <Animated.View style={[hidden ? CLEAR : SHOWN, motionEnabled && ARRIVAL]}>
      <Animated.View
        style={animatedSlideStyle}
        pointerEvents={leaving ? 'none' : 'auto'}
      >
        {children}
      </Animated.View>
    </Animated.View>
  );
};
