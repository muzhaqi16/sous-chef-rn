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
  /** Null offline before the server answered: the card says it shows once online. */
  nutritionSummary: NutritionSummary | null;
  /** Opens the nutrition beside the meals; absent, it opens in place. */
  onOpenBeside?: () => void;
}

/** The nutrition folded to one figure, until a press opens all of it. */
export const NutritionSummaryCard: React.FC<NutritionSummaryCardProps> = ({
  nutritionSummary,
  nutritionGoalProgress,
  day,
  onSetGoals,
  onOpenBeside,
}) => {
  const { t } = useTranslation('mealPlan');
  const [expanded, setExpanded] = useState(false);

  if (!nutritionSummary) {
    return (
      <NutritionHeading
        note={t('mealPlanMain.nutritionNotHeld')}
        expanded={false}
      />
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
  const isOpen = expanded && !onOpenBeside;
  const foldedNote = day ? dayFigure : kcalPerDay;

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
            nutritionGoalProgress={nutritionGoalProgress}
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
