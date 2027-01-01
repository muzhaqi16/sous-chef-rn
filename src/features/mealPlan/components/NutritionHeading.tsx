import React from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { ExpandChevron } from '#components/atoms/ExpandChevron';
import { Text } from '#components/atoms/Text';
import { Pressable } from '#components/atoms/themedComponents';

interface NutritionHeadingProps {
  /** What the folded nutrition comes to. */
  note?: string;
  expanded: boolean;
  /** Whether it opens beside the meals, not under this heading. */
  opensBeside?: boolean;
  /** Absent while there is nothing to open. */
  onPress?: () => void;
  /** Measured to its text, its press reaching past it, to stand level with a meal's. */
  pulled?: boolean;
}

/** The nutrition's title, which opens and folds it. */
export const NutritionHeading: React.FC<NutritionHeadingProps> = ({
  note,
  expanded,
  opensBeside = false,
  onPress,
  pulled = false,
}) => {
  const { t } = useTranslation('mealPlan');
  const words = (
    <View style={styles.words}>
      <Text role="bodyStrong">{t('nutritionSummary.title')}</Text>
      {note ? (
        <Text role="caption" tone="secondary">
          {note}
        </Text>
      ) : null}
    </View>
  );
  const style = [styles.heading, pulled && styles.pulled];
  return onPress ? (
    <Pressable
      onPress={onPress}
      style={style}
      accessibilityState={{ expanded }}
    >
      {words}
      <ExpandChevron
        expanded={expanded}
        opens={opensBeside ? 'right' : 'below'}
        tone="textTertiary"
      />
    </Pressable>
  ) : (
    <View style={style}>{words}</View>
  );
};

NutritionHeading.displayName = 'NutritionHeading';

const styles = StyleSheet.create(theme => ({
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    paddingVertical: theme.spacing.sm,
  },
  pulled: {
    marginVertical: -theme.spacing.sm,
  },
  // The note takes a line of its own when the two don't fit on one.
  words: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: theme.spacing.sm,
  },
}));
