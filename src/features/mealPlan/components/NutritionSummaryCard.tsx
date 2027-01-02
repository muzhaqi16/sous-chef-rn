import React, { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import {
  NutritionFigures,
  type NutritionFiguresProps,
} from './NutritionFigures';
import { NutritionHeading } from './NutritionHeading';
import { Reveal } from '#components/atoms/Reveal';
import type { NutritionSummary } from '#entities/mealPlan/domain/planFigures';

interface NutritionSummaryCardProps
  extends Omit<NutritionFiguresProps, 'nutritionSummary' | 'onPanel'> {
  /** Null until the server has answered. */
  nutritionSummary: NutritionSummary | null;
  /** Why there are no figures; absent while they are on their way. */
  unread?: string;
  /** Opens the nutrition beside the meals; absent, it opens in place. */
  onOpenBeside?: () => void;
}

/** The nutrition folded to one figure, until a press opens all of it. */
export const NutritionSummaryCard: React.FC<NutritionSummaryCardProps> = ({
  nutritionSummary,
  unread,
  goals,
  goalProgress,
  day,
  onSetGoals,
  onOpenBeside,
}) => {
  const { t } = useTranslation('mealPlan');
  const [expanded, setExpanded] = useState(false);

  if (!nutritionSummary) {
    return (
      <NutritionHeading
        note={unread ?? t('labels.loading')}
        expanded={false}
        opensBeside={!!onOpenBeside}
        onPress={onOpenBeside}
      />
    );
  }

  const averageCalories = nutritionSummary.dailyAverage.calories;
  const averageFigure =
    averageCalories === null
      ? t('nutritionSummary.dayUnknown')
      : t('nutritionSummary.kcalPerDay', {
          count: Math.round(averageCalories),
        });
  const dayCalories = day?.nutrition.calories ?? null;
  const dayFigure =
    dayCalories === null
      ? t('nutritionSummary.dayUnknown')
      : t('nutritionSummary.kcalPerServing', {
          count: Math.round(dayCalories),
        });
  const isOpen = expanded && !onOpenBeside;
  const foldedNote = day ? dayFigure : averageFigure;

  return (
    <View>
      <NutritionHeading
        note={isOpen ? undefined : foldedNote}
        expanded={isOpen}
        opensBeside={!!onOpenBeside}
        onPress={onOpenBeside ?? (() => setExpanded(prev => !prev))}
      />

      <Reveal open={isOpen}>
        <View style={styles.body}>
          <NutritionFigures
            nutritionSummary={nutritionSummary}
            goals={goals}
            goalProgress={goalProgress}
            day={day}
            onSetGoals={onSetGoals}
          />
        </View>
      </Reveal>
    </View>
  );
};

NutritionSummaryCard.displayName = 'NutritionSummaryCard';

const styles = StyleSheet.create(theme => ({
  body: {
    paddingBottom: theme.spacing.md,
  },
}));
