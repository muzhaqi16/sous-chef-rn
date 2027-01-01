import React from 'react';
import { View } from 'react-native';
import { useTranslation, type TranslationKey } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { Text, type TextTone } from '#components/atoms/Text';
import {
  NUTRIENTS,
  type GoalProgress,
  type GoalStatus,
  type Nutrient,
  type NutrientProgress,
} from '#entities/mealPlan/domain/planFigures';
import { ProgressBar } from '#components/atoms/ProgressBar';

interface NutritionGoalProgressProps {
  progress: GoalProgress;
}

const NUTRIENT_LABEL_KEYS: Record<Nutrient, TranslationKey<'mealPlan'>> = {
  calories: 'labels.calories',
  protein: 'labels.proteinG',
  carbs: 'labels.carbsG',
  fat: 'nutritionGoal.labelFatG',
};

const STATUS_LABEL_KEYS: Record<GoalStatus, TranslationKey<'mealPlan'>> = {
  ON_TARGET: 'nutritionGoal.statusOnTarget',
  UNDER_TARGET: 'nutritionGoal.statusUnder',
  OVER_TARGET: 'nutritionGoal.statusOver',
};

const STATUS_BAR_TONE: Record<GoalStatus, 'success' | 'warning' | 'error'> = {
  ON_TARGET: 'success',
  UNDER_TARGET: 'warning',
  OVER_TARGET: 'error',
};

const STATUS_TEXT_TONE: Record<GoalStatus, TextTone> = {
  ON_TARGET: 'success',
  UNDER_TARGET: 'warning',
  OVER_TARGET: 'danger',
};

function NutrientBar({
  label,
  progress: { target, current, percentage, status },
}: {
  label: string;
  progress: NutrientProgress;
}) {
  const { t } = useTranslation('mealPlan');
  return (
    <View style={barStyles.container}>
      <View style={barStyles.labelRow}>
        <Text role="label">{label}</Text>
        {status ? (
          <Text role="label" tone={STATUS_TEXT_TONE[status]}>
            {t(STATUS_LABEL_KEYS[status])}
          </Text>
        ) : null}
      </View>
      {percentage === null ? null : (
        <ProgressBar
          value={percentage / 100}
          tone={status ? STATUS_BAR_TONE[status] : 'accent'}
          accessibilityLabel={label}
        />
      )}
      <View style={barStyles.valueRow}>
        <Text role="caption" tone="secondary">
          {current === null ? '–' : Math.round(current)} / {Math.round(target)}
        </Text>
        {percentage === null ? null : (
          <Text role="caption" tone="tertiary">
            {Math.round(percentage)}%
          </Text>
        )}
      </View>
    </View>
  );
}

/** The score over the plan's full days; with none, the share its meals give. */
export const NutritionGoalProgress: React.FC<NutritionGoalProgressProps> = ({
  progress: { scored, onlyMealType, nutrients },
}) => {
  const { t } = useTranslation('mealPlan');
  return (
    <View style={styles.container}>
      {scored ? (
        <View>
          <View style={styles.scoreRow}>
            <Text role="bodyStrong">{t('nutritionGoal.overallScore')}</Text>
            <Text role="heading" tone="accent">
              {t('nutritionGoal.scoreFormat', {
                score: Math.round(scored.score),
              })}
            </Text>
          </View>
          <Text role="caption" tone="secondary">
            {t('nutritionGoal.basedOn', { count: scored.fullDays })}
          </Text>
        </View>
      ) : (
        <Text role="bodyStrong">
          {t(`nutritionGoal.planned.${onlyMealType ?? 'SEVERAL'}`)}
        </Text>
      )}

      <View style={styles.barsContainer}>
        {NUTRIENTS.map(nutrient => {
          const progress = nutrients[nutrient];
          return progress ? (
            <NutrientBar
              key={nutrient}
              label={t(NUTRIENT_LABEL_KEYS[nutrient])}
              progress={progress}
            />
          ) : null;
        })}
      </View>

      <Text role="caption" tone="secondary">
        {t('nutritionGoal.fullDaysOnly')}
      </Text>
    </View>
  );
};

NutritionGoalProgress.displayName = 'NutritionGoalProgress';

const styles = StyleSheet.create(theme => ({
  container: {
    gap: theme.spacing.md,
  },
  scoreRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  barsContainer: {
    gap: theme.spacing.sm,
  },
}));

const barStyles = StyleSheet.create(theme => ({
  container: {
    gap: theme.spacing.xs,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  valueRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
}));
