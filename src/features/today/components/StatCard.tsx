import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Card } from '#components/atoms/Card';
import { SkeletonLine } from '#components/atoms/Skeleton/SkeletonLine';
import { Text } from '#components/atoms/Text';
import { useFiguresWrap } from '#hooks/ui/useTextEnlarged';
import { type } from '#theme/foundations/type';

/** How urgent the figure is; it colours the number. */
export type StatTone = 'error' | 'warning' | 'info';

interface StatCardProps {
  count: number;
  label: string;
  tone: StatTone;
  /** Opens what the figure counts. Off at zero: there is nothing to open. */
  onPress: () => void;
  /** The figure as one phrase, such as "6 expired". */
  accessibilityLabel: string;
  testID?: string;
}

/**
 * One summary figure: a number over its label, or after it on a line of its own
 * at a large text size, opening what it counts.
 */
export const StatCard: React.FC<StatCardProps> = ({
  count,
  label,
  tone,
  onPress,
  accessibilityLabel,
  testID,
}) => {
  const variants = styles.useVariants({ wrapped: useFiguresWrap() });
  const empty = count <= 0;
  return (
    <Card
      radius="xl"
      onPress={onPress}
      disabled={empty}
      accessibilityLabel={accessibilityLabel}
      style={variants.card}
      testID={testID}
    >
      <Text role="title" tone={empty ? 'tertiary' : tone}>
        {String(Math.max(count, 0))}
      </Text>
      <StatLabel>{label}</StatLabel>
    </Card>
  );
};

/**
 * A `StatCard` whose figure is on its way: the same card and label, so it
 * keeps the card's height at every text size.
 */
export const StatCardSkeleton: React.FC<{ label: string; testID?: string }> = ({
  label,
  testID,
}) => {
  const variants = styles.useVariants({ wrapped: useFiguresWrap() });
  return (
    <Card radius="xl" style={variants.card} testID={testID}>
      <View style={variants.figure}>
        <SkeletonLine width="40%" height={type.title.fontSize} />
      </View>
      <StatLabel>{label}</StatLabel>
    </Card>
  );
};

/**
 * Wraps as far as large text needs; the row stretches the cards alike. A word
 * wider than the card breaks at a hyphen, not between letters.
 */
const StatLabel: React.FC<{ children: string }> = ({ children }) => (
  <Text role="caption" tone="secondary" android_hyphenationFrequency="normal">
    {children}
  </Text>
);

const styles = StyleSheet.create(theme => ({
  card: {
    flexGrow: 1,
    gap: theme.spacing['2xs'],
    // Never by `flex` or `flexBasis`: Yoga keeps a mounted view's first basis,
    // so a new text size would not move it. (react-native 0.88.2)
    variants: {
      wrapped: {
        true: {
          width: '100%',
          flexDirection: 'row-reverse',
          alignItems: 'center',
          justifyContent: 'space-between',
        },
        false: { width: '30%' },
      },
    },
  },
  figure: {
    minHeight: theme.type.title.lineHeight,
    justifyContent: 'center',
    variants: {
      wrapped: {
        true: { width: '20%', alignItems: 'flex-end' },
      },
    },
  },
}));
