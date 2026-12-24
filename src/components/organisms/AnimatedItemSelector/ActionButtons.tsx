import React from 'react';

import { Button } from '#components/molecules/Button';
import { StyleSheet } from 'react-native-unistyles';
import Animated, {
  FadeIn,
  FadeInUp,
  LinearTransition,
} from 'react-native-reanimated';
import { motion } from '#theme/motion';
import type { ActionButtonConfig } from './types';

interface ActionButtonsProps {
  actions: ActionButtonConfig[];
}

const ActionButton: React.FC<{
  action: ActionButtonConfig;
  index: number;
}> = ({ action, index }) => (
  <Animated.View
    entering={FadeInUp.delay(index * 15).duration(motion.timing.FAST)}
    layout={LinearTransition}
    style={styles.buttonWrapper}
  >
    <Button
      size="small"
      variant={action.variant ?? 'secondary'}
      icon={action.icon}
      title={action.label}
      onPress={action.onPress}
      disabled={action.disabled}
    />
  </Animated.View>
);

export const ActionButtons: React.FC<ActionButtonsProps> = ({ actions }) => {
  if (!actions.length) return null;

  return (
    <Animated.View
      entering={FadeIn.duration(motion.timing.INSTANT)}
      layout={LinearTransition}
      style={styles.container}
    >
      {actions.map((action, index) => (
        <ActionButton
          key={`${action.icon}-${action.label}`}
          action={action}
          index={index}
        />
      ))}
    </Animated.View>
  );
};

const styles = StyleSheet.create(theme => ({
  // Each button starts at its label's width and grows to fill the row; one that
  // cannot fit takes the next row, so a longer translation stays on one line.
  container: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
  buttonWrapper: {
    flexGrow: 1,
    flexBasis: 'auto',
    minWidth: 88,
  },
}));
