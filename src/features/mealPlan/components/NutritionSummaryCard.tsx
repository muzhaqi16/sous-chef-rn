import React, { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { Pressable } from '#components/atoms/themedComponents';
import { StyleSheet } from 'react-native-unistyles';
import {
  NutritionFigures,
  type NutritionFiguresProps,
} from './NutritionFigures';
import { Text } from '#components/atoms/Text';
import type { NutritionSummary } from '#entities/mealPlan/domain/planFigures';
import { ExpandChevron } from '#components/atoms/ExpandChevron';

interface NutritionSummaryCardProps
  extends Omit<NutritionFiguresProps, 'nutritionSummary' | 'onPanel'> {
  /** Null offline before the server answered: the card says it shows once online. */
  nutritionSummary: NutritionSummary | null;
}

/** The nutrition folded to one figure, until a press opens all of it. */
export const NutritionSummaryCard: React.FC<NutritionSummaryCardProps> = ({
  nutritionSummary,
  nutritionGoalProgress,
  day,
  onSetGoals,
}) => {
  const { t } = useTranslation('mealPlan');
  const [expanded, setExpanded] = useState(false);

  const toggle = () => setExpanded(prev => !prev);

  if (!nutritionSummary) {
    return (
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text role="bodyStrong">{t('nutritionSummary.title')}</Text>
          <Text role="caption" tone="secondary">
            {t('mealPlanMain.nutritionNotHeld')}
          </Text>
        </View>
      </View>
    );
  }

  const kcalPerDay = t('nutritionSummary.kcalPerDay', {
    count: Math.round(nutritionSummary.avgDailyCalories),
  });
  const dayCalories = day?.nutrition.calories ?? null;
  const dayFigure =
    dayCalories === null
      ? t('nutritionSummary.dayUnknown')
      : t('nutritionSummary.kcalPerServing', {
          count: Math.round(dayCalories),
        });

  return (
    <View>
      <Pressable onPress={toggle} style={styles.header}>
        <View style={styles.headerText}>
          <Text role="bodyStrong">{t('nutritionSummary.title')}</Text>
          {!expanded ? (
            <Text role="caption" tone="secondary">
              {day ? dayFigure : kcalPerDay}
            </Text>
          ) : null}
        </View>
        <ExpandChevron expanded={expanded} tone="textTertiary" />
      </Pressable>

      {expanded ? (
        <View style={styles.body}>
          <NutritionFigures
            nutritionSummary={nutritionSummary}
            nutritionGoalProgress={nutritionGoalProgress}
            day={day}
            onSetGoals={onSetGoals}
          />
        </View>
      ) : null}
    </View>
  );
};

NutritionSummaryCard.displayName = 'NutritionSummaryCard';

const styles = StyleSheet.create(theme => ({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    paddingVertical: theme.spacing.sm,
  },
  // The figure takes a line of its own when the two don't fit on one.
  headerText: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: theme.spacing.sm,
  },
  body: {
    paddingBottom: theme.spacing.md,
  },
}));
