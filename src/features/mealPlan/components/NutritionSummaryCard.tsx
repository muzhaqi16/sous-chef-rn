import React, { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { Pressable } from '#components/atoms/themedComponents';
import { StyleSheet } from 'react-native-unistyles';
import { NutritionGoalProgress } from './NutritionGoalProgress';
import { Text } from '#components/atoms/Text';
import { TextLink } from '#components/atoms/TextLink';
import { setsAnyGoal } from '#entities/mealPlan/domain/planFigures';
import { formatWeekdayMonthDay } from '#utils/formatters/date';
import type {
  DayNutrition,
  NutritionGoals,
  NutritionSummary,
  ServingNutrition,
} from '#entities/mealPlan/domain/planFigures';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { ExpandChevron } from '#components/atoms/ExpandChevron';
import { useFiguresTwoByTwo } from '#hooks/ui/useTextEnlarged';

interface NutritionSummaryCardProps {
  /** Null offline before the server answered: the card says it shows once online. */
  nutritionSummary: NutritionSummary | null;
  nutritionGoalProgress?: NutritionGoals | null;
  /** The day in view, which then leads the card; absent, the plan's average does. */
  day?: { date: Date; nutrition: DayNutrition };
  /** Opens the goals the plan tracks; absent where they are not the person's to set. */
  onSetGoals?: () => void;
}

function MacroStat({
  label,
  value,
  unit,
}: {
  label: string;
  /** Null when unknown. */
  value: number | null;
  unit: string;
}) {
  const variantStyles = statStyles.useVariants({
    twoByTwo: useFiguresTwoByTwo(),
  });
  return (
    <View style={variantStyles.container}>
      <Text role="heading">{value === null ? '–' : Math.round(value)}</Text>
      <Text role="caption" tone="tertiary">
        {unit}
      </Text>
      <Text role="caption" tone="secondary" style={variantStyles.label}>
        {label}
      </Text>
    </View>
  );
}

function MacroRow({ calories, protein, carbs, fat }: ServingNutrition) {
  const { t } = useTranslation('mealPlan');
  return (
    <View style={styles.macroRow}>
      <MacroStat
        label={t('labels.calories')}
        value={calories}
        unit={t('nutritionSummary.unitKcal')}
      />
      <MacroStat
        label={t('labels.protein')}
        value={protein}
        unit={t('nutritionSummary.unitGrams')}
      />
      <MacroStat
        label={t('labels.carbs')}
        value={carbs}
        unit={t('nutritionSummary.unitGrams')}
      />
      <MacroStat
        label={t('nutritionSummary.macroFat')}
        value={fat}
        unit={t('nutritionSummary.unitGrams')}
      />
    </View>
  );
}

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
    <View style={styles.container}>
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
          {day ? (
            <View style={styles.section}>
              <SectionHeader variant="overline">
                {formatWeekdayMonthDay(day.date)}
              </SectionHeader>
              <MacroRow {...day.nutrition} />
              <Text role="caption" tone="secondary">
                {dayCalories === null
                  ? t('nutritionSummary.dayUnknown')
                  : t('nutritionSummary.dayBasis')}
              </Text>
              {dayCalories !== null &&
              day.nutrition.mealsWithCalories < day.nutrition.meals ? (
                <Text role="caption" tone="secondary">
                  {t('nutritionSummary.dayCoverage', {
                    known: day.nutrition.mealsWithCalories,
                    total: day.nutrition.meals,
                  })}
                </Text>
              ) : null}
            </View>
          ) : null}

          {/* Daily averages */}
          <View style={styles.section}>
            <SectionHeader variant="overline">
              {t('nutritionSummary.dailyAverages')}
            </SectionHeader>
            <MacroRow
              calories={nutritionSummary.avgDailyCalories}
              protein={nutritionSummary.avgDailyProtein}
              carbs={nutritionSummary.avgDailyCarbs}
              fat={nutritionSummary.avgDailyFat}
            />
          </View>

          {/* Plan totals */}
          <View style={styles.section}>
            <SectionHeader variant="overline">
              {t('nutritionSummary.planTotals')}
            </SectionHeader>
            <View style={styles.infoRow}>
              <Text role="caption" tone="secondary">
                {t('nutritionSummary.totalMeals')}
              </Text>
              <Text role="label">{nutritionSummary.totalMeals}</Text>
            </View>
            <View style={styles.infoRow}>
              <Text role="caption" tone="secondary">
                {t('nutritionSummary.mealsWithNutritionData')}
              </Text>
              <Text role="label">
                {t('nutritionSummary.coverage', {
                  count: nutritionSummary.mealsWithNutrition,
                  percent: Math.round(nutritionSummary.coveragePercentage),
                })}
              </Text>
            </View>
          </View>

          {/* Goal progress */}
          {!!nutritionGoalProgress && (
            <View style={styles.section}>
              <SectionHeader variant="overline">
                {t('nutritionSummary.goalProgress')}
              </SectionHeader>
              {setsAnyGoal(nutritionGoalProgress) ? (
                <NutritionGoalProgress
                  overallScore={nutritionGoalProgress.overallScore}
                  caloriesProgress={nutritionGoalProgress.caloriesProgress}
                  proteinProgress={nutritionGoalProgress.proteinProgress}
                  carbsProgress={nutritionGoalProgress.carbsProgress}
                  fatProgress={nutritionGoalProgress.fatProgress}
                />
              ) : (
                <View style={styles.infoRow}>
                  <Text role="caption" tone="secondary">
                    {t('nutritionGoal.noneSet')}
                  </Text>
                  {onSetGoals ? (
                    <TextLink
                      label={t('nutritionGoal.setGoals')}
                      onPress={onSetGoals}
                    />
                  ) : null}
                </View>
              )}
            </View>
          )}
        </View>
      ) : null}
    </View>
  );
};

NutritionSummaryCard.displayName = 'NutritionSummaryCard';

const styles = StyleSheet.create(theme => ({
  container: {},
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
    gap: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
  },
  section: {
    gap: theme.spacing.sm,
  },
  macroRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: theme.spacing.xs,
  },
  infoRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: theme.spacing.sm,
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: theme.spacing.xs,
  },
}));

const statStyles = StyleSheet.create(theme => ({
  container: {
    alignItems: 'center',
    flexGrow: 1,
    // Never by `flex` or `flexBasis`: Yoga keeps a mounted view's first basis,
    // so a new text size would not move it. (react-native 0.88.2)
    variants: {
      twoByTwo: {
        true: { width: '40%' },
        false: { width: '20%' },
      },
    },
    paddingVertical: theme.spacing.sm,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
  },
  label: {
    marginTop: theme.spacing['2xs'],
  },
}));
