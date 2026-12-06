import React, { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { Pressable } from '#components/atoms/themedComponents';
import { StyleSheet } from 'react-native-unistyles';
import { NutritionGoalProgress } from './NutritionGoalProgress';
import { Text } from '#components/atoms/Text';
import type { GoalProgress } from '#graphql/generated/schemaTypes';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { ExpandChevron } from '#components/atoms/ExpandChevron';

// Structural prop types — only the fields the card actually renders. Keeps
// the component reusable across MealPlanMain and MealPlanSettingsSheet
// fragment shapes (which select different subsets of nutritionSummary).
interface NutritionSummaryShape {
  totalCalories: number;
  avgDailyCalories: number;
  avgDailyProtein: number;
  avgDailyCarbs: number;
  avgDailyFat: number;
  totalMeals: number;
  mealsWithNutrition: number;
  coveragePercentage: number;
}

interface NutritionGoalProgressShape {
  overallScore: number;
  caloriesProgress: GoalProgress | null;
  proteinProgress: GoalProgress | null;
  carbsProgress: GoalProgress | null;
  fatProgress: GoalProgress | null;
}

interface NutritionSummaryCardProps {
  /** Null offline before the server answered: the card says it shows once online. */
  nutritionSummary: NutritionSummaryShape | null;
  nutritionGoalProgress?: NutritionGoalProgressShape | null;
}

function MacroStat({
  label,
  value,
  unit,
}: {
  label: string;
  value: number;
  unit: string;
}) {
  return (
    <View style={statStyles.container}>
      <Text role="heading">{Math.round(value)}</Text>
      <Text role="caption" tone="tertiary">
        {unit}
      </Text>
      <Text role="caption" tone="secondary" style={statStyles.label}>
        {label}
      </Text>
    </View>
  );
}

export const NutritionSummaryCard: React.FC<NutritionSummaryCardProps> = ({
  nutritionSummary,
  nutritionGoalProgress,
}) => {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);

  const toggle = () => setExpanded(prev => !prev);

  if (!nutritionSummary) {
    return (
      <View style={styles.header}>
        <Text role="bodyStrong">{t('nutritionSummary.title')}</Text>
        <Text role="caption" tone="secondary">
          {t('mealPlanMain.nutritionNotHeld')}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Pressable onPress={toggle} style={styles.header}>
        <Text role="bodyStrong">{t('nutritionSummary.title')}</Text>
        <View style={styles.headerRight}>
          {!expanded ? (
            <Text role="caption" tone="secondary">
              {t('nutritionSummary.kcalPerDay', {
                count: Math.round(nutritionSummary.avgDailyCalories),
              })}
            </Text>
          ) : null}
          <ExpandChevron expanded={expanded} tone="textTertiary" />
        </View>
      </Pressable>

      {expanded ? (
        <View style={styles.body}>
          {/* Daily averages */}
          <View style={styles.section}>
            <SectionHeader variant="overline">
              {t('nutritionSummary.dailyAverages')}
            </SectionHeader>
            <View style={styles.macroRow}>
              <MacroStat
                label={t('labels.calories')}
                value={nutritionSummary.avgDailyCalories}
                unit={t('nutritionSummary.unitKcal')}
              />
              <MacroStat
                label={t('labels.protein')}
                value={nutritionSummary.avgDailyProtein}
                unit={t('nutritionSummary.unitGrams')}
              />
              <MacroStat
                label={t('labels.carbs')}
                value={nutritionSummary.avgDailyCarbs}
                unit={t('nutritionSummary.unitGrams')}
              />
              <MacroStat
                label={t('nutritionSummary.macroFat')}
                value={nutritionSummary.avgDailyFat}
                unit={t('nutritionSummary.unitGrams')}
              />
            </View>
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
            <View style={styles.infoRow}>
              <Text role="caption" tone="secondary">
                {t('nutritionSummary.totalCalories')}
              </Text>
              <Text role="label">
                {t('nutritionSummary.caloriesValue', {
                  count: Math.round(nutritionSummary.totalCalories),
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
              <NutritionGoalProgress
                overallScore={nutritionGoalProgress.overallScore}
                caloriesProgress={nutritionGoalProgress.caloriesProgress}
                proteinProgress={nutritionGoalProgress.proteinProgress}
                carbsProgress={nutritionGoalProgress.carbsProgress}
                fatProgress={nutritionGoalProgress.fatProgress}
              />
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
    justifyContent: 'space-between',
    paddingVertical: theme.spacing.sm,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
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
    justifyContent: 'space-between',
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: theme.spacing.xs,
  },
}));

const statStyles = StyleSheet.create(theme => ({
  container: {
    alignItems: 'center',
    flex: 1,
    paddingVertical: theme.spacing.sm,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    marginHorizontal: theme.spacing['2xs'],
  },
  label: {
    marginTop: theme.spacing['2xs'],
  },
}));
