import React, { useEffect, useEffectEvent, useState } from 'react';
import { View } from 'react-native';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import {
  usePreventRemove,
  type StaticScreenProps,
} from '@react-navigation/native';
import { StyleSheet } from 'react-native-unistyles';
import { RowGroup } from '#components/atoms/RowGroup';
import { Text } from '#components/atoms/Text';
import { Button } from '#components/molecules/Button';
import { Screen } from '#components/templates/Screen';
import { SubScreen } from '#components/templates/SubScreen';
import { AddMealSheet } from '#features/mealPlan/components/AddMealSheet';
import { PlannerAnswersForm } from '#features/mealPlan/components/WeekPlanner/PlannerAnswersForm';
import { PlannerNightCard } from '#features/mealPlan/components/WeekPlanner/PlannerNightCard';
import type { PlannerAnswers } from '#features/mealPlan/domain/dinnerWeek';
import { useWeekPlanner } from '#features/mealPlan/hooks/useWeekPlanner';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useActiveSheet } from '#hooks/ui/useActiveSheet';
import { useTranslation } from '#i18n';
import { reportValidationErrors } from '#utils/validation/common';
import {
  weekPlannerSchema,
  type WeekPlannerFormValues,
} from './weekPlannerFormConfig';

const formValues = ({
  nights,
  ...answers
}: PlannerAnswers): WeekPlannerFormValues => ({
  ...answers,
  nights: [...nights],
});

/** `weekOf`, a `LocalDate` key, names the week to plan; today's unless set. */
type WeekPlannerProps = StaticScreenProps<{ weekOf?: string } | undefined>;

/** A week of dinners in two steps: three answers, then the week to accept. */
export const WeekPlannerScreen: React.FC<WeekPlannerProps> = ({ route }) => {
  const { t } = useTranslation();
  const { toMealPlanMain, toRecipeDetail, toShoppingListMain } =
    useAppNavigation();
  const planner = useWeekPlanner(route.params?.weekOf);
  const { week, choosing } = planner;
  const [step, setStep] = useState<'answers' | 'week'>('answers');
  const [landedOn, setLandedOn] = useState<'list' | 'plan' | null>(null);
  const sheet = useActiveSheet<{ type: 'pickDinner'; day: string }>();

  // The profile and the plans can land after the screen opened: they fill only
  // what the person has not answered.
  const startingValues = formValues(planner.startingAnswers);
  const { control, handleSubmit } = useForm<WeekPlannerFormValues>({
    resolver: yupResolver(weekPlannerSchema),
    defaultValues: startingValues,
    values: startingValues,
    resetOptions: { keepDirtyValues: true },
  });

  const showsWeek = step === 'week' && week !== null;
  usePreventRemove(showsWeek && landedOn === null, () => setStep('answers'));

  // From an Effect, as the guard above lifts at commit (`useFormScreenExit`).
  const leave = useEffectEvent((to: 'list' | 'plan') => {
    if (to === 'list') toShoppingListMain();
    else toMealPlanMain();
  });
  useEffect(() => {
    if (landedOn) leave(landedOn);
  }, [landedOn]);

  if (!showsWeek) {
    return (
      <SubScreen
        testID={mealPlanTestIDs.plannerAnswers}
        title={t('weekPlanner.title')}
        state={{ value: planner.state, onRetry: planner.retry }}
        footer={
          planner.state === 'ready' ? (
            <Button
              title={t('weekPlanner.title')}
              size="large"
              onPress={() => {
                void handleSubmit(async answers => {
                  await planner.propose(answers);
                  setStep('week');
                }, reportValidationErrors)();
              }}
              loading={choosing !== null}
            />
          ) : undefined
        }
      >
        <PlannerAnswersForm
          control={control}
          days={planner.days}
          daysPlanned={planner.daysPlanned}
          times={planner.times}
        />
      </SubScreen>
    );
  }

  const openNights = week.nights.filter(({ kind }) => kind === 'open').length;
  const isEmpty = openNights === week.nights.length;
  const accept = async (withList: boolean) => {
    const landed = await planner.accept(withList);
    if (landed) setLandedOn(landed);
  };
  const busy = planner.accepting !== null || choosing !== null;
  const nightChoosing = (day: string) =>
    choosing === null
      ? null
      : choosing !== 'week' && choosing.day === day
      ? 'this'
      : 'other';
  const notes = [
    ...(planner.savedOnly ? [t('weekPlanner.savedOnly')] : []),
    ...(openNights > 0
      ? [t('weekPlanner.nightsOpen', { count: openNights })]
      : []),
  ];

  return (
    <Screen
      testID={mealPlanTestIDs.plannerWeek}
      header={{
        title: t('weekPlanner.title'),
        back: () => setStep('answers'),
      }}
      footer={
        <View style={styles.actions}>
          <Button
            title={t('weekPlanner.addWithList')}
            size="large"
            onPress={() => {
              void accept(true);
            }}
            loading={planner.accepting === 'list'}
            disabled={busy || isEmpty}
          />
          <Button
            title={t('weekPlanner.addOnly')}
            variant="ghost"
            onPress={() => {
              void accept(false);
            }}
            loading={planner.accepting === 'plan'}
            disabled={busy || isEmpty}
          />
        </View>
      }
    >
      {notes.length > 0 ? (
        <View style={styles.notes}>
          {notes.map(note => (
            <Text key={note} role="caption" tone="secondary">
              {note}
            </Text>
          ))}
        </View>
      ) : null}
      <RowGroup>
        {week.nights.map(night => (
          <PlannerNightCard
            key={night.day}
            night={night}
            isUnchecked={planner.isUnchecked}
            choosing={nightChoosing(night.day)}
            onOpenRecipe={recipeId => toRecipeDetail({ recipeId })}
            onSwap={day => {
              void planner.swap(day);
            }}
            onNotForMe={planner.notForMe}
            onPick={day => sheet.open({ type: 'pickDinner', day })}
          />
        ))}
      </RowGroup>
      <AddMealSheet
        visible={sheet.active !== null}
        onClose={() => sheet.close('pickDinner')}
        initialMealType="DINNER"
        onAddRecipe={(recipeId, mealType) => {
          if (sheet.active)
            planner.pick(sheet.active.day, { recipeId }, mealType);
        }}
        onAddCustomMeal={(customMealName, mealType) => {
          if (sheet.active) {
            planner.pick(sheet.active.day, { customMealName }, mealType);
          }
        }}
      />
    </Screen>
  );
};

const styles = StyleSheet.create(theme => ({
  actions: {
    gap: theme.spacing.xs,
  },
  notes: {
    gap: theme.spacing.xs,
  },
}));
