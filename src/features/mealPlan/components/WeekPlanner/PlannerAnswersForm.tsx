import React from 'react';
import { View } from 'react-native';
import { Controller, type Control } from 'react-hook-form';
import { StyleSheet } from 'react-native-unistyles';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { Text } from '#components/atoms/Text';
import { Chip } from '#components/molecules/Chip';
import { PeopleStepper } from '#components/molecules/PeopleStepper';
import { fromDateKey } from '#domain/dateKey';
import { COOKS_FOR_MAX } from '#domain/servings';
import type { WeekPlannerFormValues } from '#features/mealPlan/screens/weekPlannerFormConfig';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { useTranslation } from '#i18n';
import { formatDayOfMonth, formatWeekdayShort } from '#utils/formatters/date';

interface PlannerAnswersFormProps {
  control: Control<WeekPlannerFormValues>;
  /** The days a dinner can be planned for, and those that have one already. */
  days: readonly string[];
  daysPlanned: readonly string[];
  /** The time limits offered, in minutes. */
  times: readonly number[];
}

/** "Thu 17", as short as a chip needs. */
const nightLabel = (day: string): string => {
  const date = fromDateKey(day);
  return `${formatWeekdayShort(date)} ${formatDayOfMonth(date)}`;
};

/** The three questions a week of dinners starts from, each already answered. */
export const PlannerAnswersForm: React.FC<PlannerAnswersFormProps> = ({
  control,
  days,
  daysPlanned,
  times,
}) => {
  const { t } = useTranslation('mealPlan');
  return (
    <>
      <Controller
        control={control}
        name="nights"
        render={({ field, fieldState }) => (
          <View style={styles.question}>
            <SectionHeader>{t('weekPlanner.nights')}</SectionHeader>
            <View style={styles.chips}>
              {days.map(day => (
                <Chip
                  key={day}
                  label={nightLabel(day)}
                  selected={field.value.includes(day)}
                  onPress={() =>
                    field.onChange(
                      field.value.includes(day)
                        ? field.value.filter(night => night !== day)
                        : [...field.value, day].sort(),
                    )
                  }
                  testID={mealPlanTestIDs.plannerNightChip(day)}
                />
              ))}
            </View>
            {daysPlanned.length > 0 && (
              <Text role="caption" tone="secondary">
                {t('weekPlanner.nightsPlanned', {
                  days: daysPlanned.map(nightLabel).join(', '),
                })}
              </Text>
            )}
            {!!fieldState.error?.message && (
              <Text role="error" tone="error">
                {fieldState.error.message}
              </Text>
            )}
          </View>
        )}
      />
      <Controller
        control={control}
        name="people"
        render={({ field }) => (
          <View style={styles.question}>
            <SectionHeader>{t('weekPlanner.people')}</SectionHeader>
            <PeopleStepper
              value={field.value}
              min={1}
              max={COOKS_FOR_MAX}
              onChange={field.onChange}
              label={t('weekPlanner.people')}
            />
          </View>
        )}
      />
      <Controller
        control={control}
        name="maxMinutes"
        render={({ field }) => (
          <View style={styles.question}>
            <SectionHeader>{t('weekPlanner.time')}</SectionHeader>
            <View style={styles.chips}>
              {times.map(minutes => (
                <Chip
                  key={minutes}
                  label={t('labels.min', { count: minutes })}
                  selected={field.value === minutes}
                  onPress={() => field.onChange(minutes)}
                />
              ))}
              <Chip
                label={t('weekPlanner.anyTime')}
                selected={field.value === null}
                onPress={() => field.onChange(null)}
              />
            </View>
          </View>
        )}
      />
    </>
  );
};

const styles = StyleSheet.create(theme => ({
  question: {
    gap: theme.layout.stackGap,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
}));
