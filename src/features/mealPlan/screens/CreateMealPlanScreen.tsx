import React, { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import type { StaticScreenProps } from '@react-navigation/native';

import { Pressable } from '#components/atoms/themedComponents';
import { alertService } from '#services/alertService';
import { localizedErrorMessage } from '#services/errorService';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { MEAL_PLAN_TYPE_LABEL_KEYS } from '#features/mealPlan/utils/mealPlanEnumLabels';
import { Icon } from '#components/atoms/Icon';
import { FormScreen } from '#components/templates/FormScreen';
import { FormInput } from '#components/atoms/FormInput';
import { FormTextArea } from '#components/atoms/FormTextArea';
import { FormSelect } from '#components/molecules/FormSelect';
import { FormCheckbox } from '#components/molecules/FormCheckbox';
import { SegmentedControl } from '#components/molecules/SegmentedControl';
import { DatePickerField } from '#components/molecules/DatePickerField';
import { AmountInput } from '#components/molecules/AmountInput';
import { TemplateBrowserSheet } from '#features/mealPlan/components/TemplateBrowserSheet';
import { TemplatePreviewSheet } from '#features/mealPlan/components/TemplatePreviewSheet';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useFormScreenExit } from '#hooks/navigation/useFormScreenExit';
import { useMealPlanActions } from '#features/mealPlan/hooks/useMealPlanActions';
import { useMealTemplateActions } from '#features/mealPlan/hooks/useMealTemplateActions';
import { useDietaryProfile } from '#features/profile/hooks/useDietaryProfile';
import { useHomeQuery } from '#features/home/hooks/useHomeQuery';
import {
  useSelectedHomeId,
  useSetPendingTabAdd,
  useUsesWithoutAccount,
} from '#store/useAppStore';
import type { MealPlanType } from '#entities/mealPlan/domain/mealPlan';
import { useHeldMealTemplate } from '#entities/mealPlan/mealTemplateData';
import { Text } from '#components/atoms/Text';
import type { Translate } from '#i18n/types';
import { reportValidationErrors } from '#utils/validation/common';
import {
  DEFAULT_PLAN_SERVINGS,
  createMealPlanDefaults,
  createMealPlanSchema,
  newMealPlan,
  PERSONAL_VALUE,
  type CreateMealPlanFormValues,
} from '#features/mealPlan/utils/createMealPlanFormConfig';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { usePreferredCurrency } from '#hooks/settings/useMoney';

const PLAN_TYPES: readonly MealPlanType[] = ['WEEKLY', 'MONTHLY'];

/** The fields that render their own validation message. */
const FIELDS_WITH_MESSAGES: ReadonlyArray<keyof CreateMealPlanFormValues> = [
  'name',
  'description',
  'startsOn',
];

function getPlanTypeFormatter(t: Translate<'mealPlan'>) {
  return (value: MealPlanType): string => t(MEAL_PLAN_TYPE_LABEL_KEYS[value]);
}

/** Opened from "add a meal" with no plan: a landed save asks Plan for the meal. */
type CreateMealPlanParams = { thenAddMeal?: boolean } | undefined;

export const CreateMealPlanScreen: React.FC<
  Partial<StaticScreenProps<CreateMealPlanParams>>
> = ({ route }) => {
  const { t } = useTranslation('mealPlan');
  const withoutAccount = useUsesWithoutAccount();
  const { goBack } = useAppNavigation();
  const { createMealPlan, creating } = useMealPlanActions();
  const { createPlanFromTemplate, creatingFromTemplate } =
    useMealTemplateActions();
  const { homes } = useHomeQuery();
  const { profile: dietaryProfile } = useDietaryProfile();
  const selectedHomeId = useSelectedHomeId();
  // A new plan's budget is in the account's currency.
  const currency = usePreferredCurrency();

  const cooksFor = dietaryProfile?.cooksFor ?? null;
  const {
    control,
    handleSubmit,
    setError,
    getFieldState,
    setValue,
    formState: { isDirty },
  } = useForm<CreateMealPlanFormValues>({
    resolver: yupResolver(createMealPlanSchema),
    defaultValues: createMealPlanDefaults(selectedHomeId, cooksFor),
  });
  const { unsavedChanges, leave } = useFormScreenExit(isDirty);
  const thenAddMeal = route?.params?.thenAddMeal === true;
  const setPendingTabAdd = useSetPendingTabAdd();
  const leaveForPlan = () => {
    if (thenAddMeal) setPendingTabAdd({ tab: 'MealPlan', actionKey: 'meal' });
    leave();
  };
  // The profile can answer after the form mounted: it fills servings only
  // while the user has not changed them.
  useEffect(() => {
    if (cooksFor === null || getFieldState('servings').isDirty) return;
    setValue('servings', String(cooksFor));
  }, [cooksFor, getFieldState, setValue]);

  const homeOptions = (() => {
    const opts = [{ label: t('mealPlan.personal'), value: PERSONAL_VALUE }];
    for (const home of homes) {
      if (home.id && home.name) {
        opts.push({ label: home.name, value: home.id });
      }
    }
    return opts;
  })();

  // Template state
  const [templateBrowserVisible, setTemplateBrowserVisible] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(
    null,
  );
  const { template: selectedTemplate } =
    useHeldMealTemplate(selectedTemplateId);
  const [templatePreviewVisible, setTemplatePreviewVisible] = useState(false);

  const handleSelectTemplate = (templateId: string) => {
    setSelectedTemplateId(templateId);
    setTemplateBrowserVisible(false);
    setTemplatePreviewVisible(true);
  };

  const handleCreateFromTemplate = async (config: {
    templateId: string;
    startsOn: string;
    name?: string;
    servings?: number;
  }) => {
    const result = await createPlanFromTemplate(config);
    if (result) {
      setTemplatePreviewVisible(false);
      setSelectedTemplateId(null);
      leaveForPlan();
    }
  };

  const onValid = async (values: CreateMealPlanFormValues) => {
    const plan = newMealPlan(values, {
      currencyCode: currency,
      dietaryProfileId: dietaryProfile?.id ?? null,
    });
    if (!plan) return;

    let outcome;
    try {
      outcome = await createMealPlan(plan, { present: 'none' });
    } catch (error) {
      alertService.alert(
        t('labels.error'),
        localizedErrorMessage(error, t('mealPlan.failedToCreate')),
      );
      return;
    }

    if (outcome.status !== 'failed') {
      leaveForPlan();
      return;
    }
    // A refusal naming a field the form shows a message for lands on it.
    const { failure } = outcome;
    const field = FIELDS_WITH_MESSAGES.find(key => key === failure.field);
    if (field) {
      setError(field, { type: 'server', message: failure.body });
      return;
    }
    alertService.alert(failure.title, failure.body);
  };

  return (
    <FormScreen
      title={t('labels.createMealPlan')}
      onClose={goBack}
      onSave={handleSubmit(onValid, reportValidationErrors)}
      loading={creating}
      unsavedChanges={unsavedChanges}
      testID={mealPlanTestIDs.createScreen}
    >
      {thenAddMeal ? (
        <Text role="body" tone="secondary">
          {t('mealPlan.addNeedsPlan')}
        </Text>
      ) : null}

      <Controller
        control={control}
        name="name"
        render={({ field, fieldState }) => (
          <FormInput
            ref={field.ref}
            label={t('mealPlan.name')}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            placeholder={t('mealPlan.namePlaceholder')}
            required
            testID={mealPlanTestIDs.createNameInput}
          />
        )}
      />

      <Controller
        control={control}
        name="description"
        render={({ field, fieldState }) => (
          <FormTextArea
            ref={field.ref}
            label={t('labels.description')}
            value={field.value}
            onChangeText={field.onChange}
            error={fieldState.error?.message}
            placeholder={t('mealPlan.descriptionPlaceholder')}
            testID={mealPlanTestIDs.createDescriptionInput}
          />
        )}
      />

      <Controller
        control={control}
        name="planType"
        render={({ field }) => (
          <SegmentedControl
            label={t('mealPlan.planType')}
            options={PLAN_TYPES}
            value={field.value}
            onChange={field.onChange}
            formatLabel={getPlanTypeFormatter(t)}
            required
          />
        )}
      />

      <Controller
        control={control}
        name="startsOn"
        render={({ field, fieldState }) => (
          <DatePickerField
            label={t('labels.startDate')}
            value={field.value}
            onChange={field.onChange}
            error={fieldState.error?.message}
            minimumDate={new Date()}
            required
          />
        )}
      />

      <Controller
        control={control}
        name="servings"
        render={({ field, fieldState }) => (
          <AmountInput
            ref={field.ref}
            label={t('labels.defaultServings')}
            value={field.value}
            onChangeText={field.onChange}
            error={fieldState.error?.message}
            placeholder={String(DEFAULT_PLAN_SERVINGS)}
            min={1}
            step={1}
            notation="decimal"
          />
        )}
      />

      <Controller
        control={control}
        name="budget"
        render={({ field, fieldState }) => (
          <FormInput
            ref={field.ref}
            label={t('mealPlan.budgetAmount')}
            value={field.value}
            onChangeText={field.onChange}
            error={fieldState.error?.message}
            placeholder={t('mealPlan.budgetPlaceholder')}
            keyboardType="numeric"
            testID={mealPlanTestIDs.createBudgetInput}
          />
        )}
      />

      {!!dietaryProfile && !withoutAccount && (
        <Controller
          control={control}
          name="trackNutrition"
          render={({ field }) => (
            <FormCheckbox
              label={t('labels.trackNutritionGoals')}
              checked={field.value}
              onPress={() => field.onChange(!field.value)}
            />
          )}
        />
      )}

      {homeOptions.length > 1 && (
        <Controller
          control={control}
          name="homeSelection"
          render={({ field }) => (
            <FormSelect
              label={t('mealPlan.shareWith')}
              value={field.value}
              onValueChange={field.onChange}
              options={homeOptions}
              placeholder={t('mealPlan.personal')}
            />
          )}
        />
      )}

      {/* Create from template link */}
      <Pressable
        onPress={() => setTemplateBrowserVisible(true)}
        style={({ pressed }) => [
          createFromTemplateStyles.link,
          pressed && createFromTemplateStyles.linkPressed,
        ]}
      >
        <Icon
          name="document-text-outline"
          size="xsPlus"
          color={createFromTemplateStyles.linkIcon.color}
        />
        <Text role="bodyStrong" tone="accent">
          {t('mealPlan.orCreateFromTemplate')}
        </Text>
      </Pressable>

      {/* Template Browser Sheet */}
      <TemplateBrowserSheet
        visible={templateBrowserVisible}
        onClose={() => setTemplateBrowserVisible(false)}
        onSelectTemplate={handleSelectTemplate}
      />

      {/* Template Preview Sheet */}
      <TemplatePreviewSheet
        visible={templatePreviewVisible}
        template={selectedTemplate}
        onClose={() => {
          setTemplatePreviewVisible(false);
          setSelectedTemplateId(null);
        }}
        onConfirm={handleCreateFromTemplate}
        confirmLoading={creatingFromTemplate}
      />
    </FormScreen>
  );
};

const createFromTemplateStyles = StyleSheet.create(theme => ({
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    paddingVertical: theme.spacing.lg,
  },
  linkPressed: {
    opacity: theme.opacity.pressed,
  },
  linkIcon: {
    color: theme.colors.primaryText,
  },
}));
