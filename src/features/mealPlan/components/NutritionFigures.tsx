import React from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { NutritionGoalProgress } from './NutritionGoalProgress';
import { Divider } from '#components/atoms/Divider';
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
import { useFiguresWrap } from '#hooks/ui/useTextEnlarged';

export interface NutritionFiguresProps {
  nutritionSummary: NutritionSummary;
  nutritionGoalProgress?: NutritionGoals | null;
  /** The day in view, which then leads; absent, the plan's average does. */
  day?: { date: Date; nutrition: DayNutrition };
  /** Opens the goals the plan tracks; absent where they are not the person's to set. */
  onSetGoals?: () => void;
  /** Drawn on a panel, whose fill the figures share, with a rule between parts. */
  onPanel?: boolean;
}

function MacroStat({
  label,
  value,
  unit,
  onPanel,
}: {
  label: string;
  /** Null when unknown. */
  value: number | null;
  unit: string;
  onPanel: boolean;
}) {
  const variantStyles = statStyles.useVariants({
    twoByTwo: useFiguresWrap(),
    onPanel,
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

interface MacroRowProps extends ServingNutrition {
  onPanel: boolean;
}

function MacroRow({ calories, protein, carbs, fat, onPanel }: MacroRowProps) {
  const { t } = useTranslation('mealPlan');
  return (
    <View style={styles.macroRow}>
      <MacroStat
        label={t('labels.calories')}
        value={calories}
        unit={t('nutritionSummary.unitKcal')}
        onPanel={onPanel}
      />
      <MacroStat
        label={t('labels.protein')}
        value={protein}
        unit={t('nutritionSummary.unitGrams')}
        onPanel={onPanel}
      />
      <MacroStat
        label={t('labels.carbs')}
        value={carbs}
        unit={t('nutritionSummary.unitGrams')}
        onPanel={onPanel}
      />
      <MacroStat
        label={t('nutritionSummary.macroFat')}
        value={fat}
        unit={t('nutritionSummary.unitGrams')}
        onPanel={onPanel}
      />
    </View>
  );
}

/** The day's nutrition, then the plan's average, totals and goals. */
export const NutritionFigures: React.FC<NutritionFiguresProps> = ({
  nutritionSummary,
  nutritionGoalProgress,
  day,
  onSetGoals,
  onPanel = false,
}) => {
  const { t } = useTranslation('mealPlan');
  const rule = onPanel ? <Divider /> : null;
  const dayCalories = day?.nutrition.calories ?? null;
  const dayBasis =
    dayCalories === null
      ? t('nutritionSummary.dayUnknown')
      : t('nutritionSummary.dayBasis');
  const dayNote = day?.nutrition.meals === 0 ? t('emptyDay.title') : dayBasis;

  return (
    <View style={[styles.body, onPanel && styles.bodyOnPanel]}>
      {day ? (
        <View style={styles.section}>
          <SectionHeader variant="overline">
            {formatWeekdayMonthDay(day.date)}
          </SectionHeader>
          {day.nutrition.meals > 0 ? (
            <MacroRow {...day.nutrition} onPanel={onPanel} />
          ) : null}
          <Text role="caption" tone="secondary">
            {dayNote}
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
      {day ? rule : null}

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
          onPanel={onPanel}
        />
      </View>

      {rule}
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

      {nutritionGoalProgress ? rule : null}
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
  );
};

NutritionFigures.displayName = 'NutritionFigures';

const styles = StyleSheet.create(theme => ({
  body: {
    gap: theme.spacing.lg,
  },
  bodyOnPanel: {
    gap: theme.spacing.md,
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
      onPanel: {
        true: {},
        false: {
          paddingVertical: theme.spacing.sm,
          backgroundColor: theme.colors.surface,
        },
      },
    },
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
  },
  label: {
    marginTop: theme.spacing['2xs'],
  },
}));
