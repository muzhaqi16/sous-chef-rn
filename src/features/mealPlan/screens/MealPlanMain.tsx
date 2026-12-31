import { toDateKey } from '#domain/dateKey';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import React, { useState } from 'react';
import { useTranslation } from '#i18n';
import { parseISO } from 'date-fns';
import type { BarAction } from '#components/molecules/BarActions';
import { MealPlanEmptyState } from '#features/mealPlan/components/MealPlanEmptyState';
import { MealPlanDayView } from '#features/mealPlan/components/MealPlanDayView';
import {
  MealPlanSheets,
  type MealPlanSheet,
} from '#features/mealPlan/components/MealPlanSheets';
import { DataStateView } from '#components/organisms/DataStateView';
import { useDataState } from '#hooks/app/useDataState';
import { AnimatedItemSelector } from '#components/organisms/AnimatedItemSelector/AnimatedItemSelector';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useTabBarAddMenu } from '#hooks/navigation/useTabBarAddMenu';
import { useTabBarSetters } from '#context/TabBarActionsContext';
import { useSelectorManagement } from '#hooks/ui/useSelectorManagement';
import { useActiveSheet } from '#hooks/ui/useActiveSheet';
import { useMealPlans } from '#features/mealPlan/hooks/useMealPlans';
import { useWeekPlannerOffer } from '#features/mealPlan/hooks/useWeekPlannerOffer';
import { useMealPlanFigures } from '#features/mealPlan/hooks/useMealPlanFigures';
import { useSetNutritionGoals } from '#features/mealPlan/screens/useSetNutritionGoals';
import { useActiveMealPlan } from './useActiveMealPlan';
import { useMealPlanItemHandlers } from './useMealPlanItemHandlers';
import { useMealPlanGuide } from './useMealPlanGuide';
import { useMealPlanCalendar } from '#features/mealPlan/hooks/useMealPlanCalendar';
import { useDailyMeals } from '#features/mealPlan/hooks/useDailyMeals';
import { useMealPlanSelectorConfig } from '#features/mealPlan/screens/useMealPlanSelectorConfig';
import { MealPlanFilterBar } from '#features/mealPlan/components/MealPlanFilterBar';
import {
  EMPTY_MEAL_PLAN_FILTERS,
  type MealPlanFilterState,
} from '#features/mealPlan/utils/mealPlanFilters';
import { useMealPlanPermissions } from '#features/mealPlan/hooks/useMealPlanPermissions';
import { DeferredScreen } from '#components/performance/DeferredScreen';
import { MealPlanSkeleton } from '#features/mealPlan/components/skeletons/MealPlanSkeleton';
import {
  useSelectedMealPlanId,
  useSetSelectedMealPlanId,
} from '#store/useAppStore';
import {
  useHeldMealPlan,
  usePlannedMeals,
} from '#entities/mealPlan/mealPlanData';
import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import { useTabScreenLifecycle } from '#hooks/performance/useTabScreenLifecycle';
import { usePullToRefresh } from '#hooks/app/usePullToRefresh';
import { refreshedTogether } from '#utils/refreshOutcome';
import { Text } from '#components/atoms/Text';
import { Screen, type ScreenHeaderConfig } from '#components/templates/Screen';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';

const noop = () => {};

/** The chrome a plan-less Meal Plan shows, before the DeferredScreen gate and
 *  again while the plan list is still arriving; only the second is the screen. */
const MealPlanMainFallback: React.FC<{ testID?: string }> = ({ testID }) => {
  const { t } = useTranslation('mealPlan');
  // The loaded header and strip over the plan it opens on: the pick, else the
  // current plan (`useActiveMealPlan`).
  const selectedMealPlanId = useSelectedMealPlanId();
  const { currentPlan } = useMealPlans();
  const { plan } = useHeldMealPlan(
    selectedMealPlanId ?? currentPlan?.id ?? null,
  );
  const meals = usePlannedMeals(plan?.id ?? null);
  const { canGenerateShoppingList } = useMealPlanPermissions(plan);
  const headerActions: BarAction[] = [];
  if (canGenerateShoppingList) {
    headerActions.push({
      icon: 'cart-outline',
      onPress: noop,
      accessibilityLabel: t('mealPlanMain.generateShoppingListLabel'),
    });
  }
  headerActions.push({
    icon: 'ellipsis-vertical',
    onPress: noop,
    accessibilityLabel: t('mealPlanMain.planSettingsLabel'),
  });
  return (
    <Screen
      testID={testID}
      header={
        plan
          ? {
              variant: 'tab',
              title: plan.name,
              switchable: { onPress: noop },
              actions: headerActions,
            }
          : { variant: 'tab', title: t('labels.mealPlan') }
      }
      scroll="list"
      gutter="none"
    >
      <MealPlanSkeleton
        daysWithMeals={new Set(meals.map(meal => meal.plannedOn))}
      />
    </Screen>
  );
};

/** Gates the heavy work behind DeferredScreen: the skeleton paints instantly and
 *  MealPlanMainInner mounts on the deferred re-render. */
export const MealPlanMain: React.FC = () => {
  const { t } = useTranslation('mealPlan');
  return (
    <HeldDataGate
      header={{ variant: 'tab', title: t('labels.mealPlan') }}
      testID={mealPlanTestIDs.screen}
    >
      <DeferredScreen
        fallback={<MealPlanMainFallback />}
        component={MealPlanMainInner}
      />
    </HeldDataGate>
  );
};

/**
 * Inner component that runs all heavy hooks.
 * Only mounts after isReady is true, so the skeleton paints instantly.
 */
const MealPlanMainInner: React.FC = () => {
  const { t } = useTranslation('mealPlan');
  const { toCreateMealPlan, toMealTemplateBuilder, toWeekPlanner } =
    useAppNavigation();
  const { setOverlayOpen } = useTabBarSetters();

  // Plan selector state
  const setSelectedMealPlanId = useSetSelectedMealPlanId();
  const {
    selectorVisible,
    handleOpenSelector,
    closeSelector,
    handleOverlayOpen,
    handleOverlayClose,
  } = useSelectorManagement({ setOverlayOpen });

  const sheets = useActiveSheet<MealPlanSheet>();
  const openAddMeal = (mealType?: MealType) =>
    sheets.open({ type: 'addMeal', mealType });

  // The held plans, and the one the screen opens on.
  const {
    currentPlan,
    mealPlans,
    loading: plansLoading,
    hasResult: plansHasResult,
    skipped: plansSkipped,
    refetch: refetchPlans,
  } = useMealPlans();

  const plan = useActiveMealPlan(currentPlan?.id ?? null);
  const { activePlanId, mealPlan: activeMealPlan, meals, refetch } = plan;
  const figures = useMealPlanFigures(activePlanId);
  const setGoals = useSetNutritionGoals(
    activeMealPlan?.dietaryProfileId ?? null,
  );

  // Lifecycle: perf tracking
  useTabScreenLifecycle({
    screenName: 'MealPlanMain',
    telemetryProperties: () => ({
      plan_id: activePlanId,
      item_count: meals.length,
      has_plans: mealPlans.length > 0,
    }),
  });

  // Pull-to-refresh asks the feed for what changed, and the plan's figures.
  const { refreshing, onRefresh: handleRefresh } = usePullToRefresh(() =>
    refreshedTogether([refetch(), figures.refetch()]),
  );
  const { onRefresh: handleRetryPlans } = usePullToRefresh(refetchPlans);

  // Today's plan can be held ahead of the rest, and shows without them.
  const plansState = useDataState({
    loading: plansLoading,
    hasResult: plansHasResult || mealPlans.length > 0,
    skipped: plansSkipped,
    isEmpty: mealPlans.length === 0,
  });

  // A plan named but not held yet has no meals on the device, which is not
  // the same as a plan with empty days.
  const planState = useDataState({
    loading: plan.loading,
    hasResult: !!activeMealPlan,
    isEmpty: false,
    skipped: !activePlanId,
  });
  const planUnavailable = planState === 'error' || planState === 'offline';

  const permissions = useMealPlanPermissions(activeMealPlan);

  const calendar = useMealPlanCalendar({
    minDate: activeMealPlan?.startsOn
      ? parseISO(activeMealPlan.startsOn)
      : undefined,
    maxDate: activeMealPlan?.endsOn
      ? parseISO(activeMealPlan.endsOn)
      : undefined,
  });
  const day = useDailyMeals(meals, calendar.selectedDate);
  // The week the strip shows; in the month, the selected day's.
  const dayInView = toDateKey(
    calendar.viewMode === 'month'
      ? calendar.selectedDate
      : calendar.weekDays[0] ?? calendar.selectedDate,
  );
  const offersPlanner = useWeekPlannerOffer(dayInView);
  const planWeekInView = () => toWeekPlanner({ weekOf: dayInView });
  const plansDinners = useFeatureFlag('weekPlanner') && permissions.canEdit;
  const itemHandlers = useMealPlanItemHandlers({
    plan,
    selectedDate: calendar.selectedDate,
    sheets,
  });

  const createPlan = () => toCreateMealPlan();

  // Always registered, so the `+` says why it cannot add rather than doing
  // nothing. Until the plan is known the add waits, as one Today handed over
  // does; with no plan it starts one, whose form hands the add back.
  const mealNeedsPlan = plansState === 'empty';
  const mealAdd = (() => {
    if (permissions.canEdit || mealNeedsPlan) return { pending: false };
    if (activeMealPlan) {
      return { disabledReason: t('mealPlan.noAddPermission'), pending: false };
    }
    if (plansState === 'error' || plansState === 'offline') {
      return { disabledReason: t('mealPlan.needsThePlan'), pending: false };
    }
    return { disabledReason: t('labels.loading'), pending: true };
  })();
  useTabBarAddMenu([
    {
      key: 'meal',
      label: t('mealTemplateBuilder.addMeal'),
      icon: 'add',
      onPress: () => {
        if (mealNeedsPlan) toCreateMealPlan({ thenAddMeal: true });
        else openAddMeal();
      },
      ...mealAdd,
    },
  ]);

  // Filters narrow the selector's list only, so the calendar's selected plan is
  // never disturbed by a filter that would exclude it.
  const [planFilters, setPlanFilters] = useState<MealPlanFilterState>(
    EMPTY_MEAL_PLAN_FILTERS,
  );

  const planConfig = useMealPlanSelectorConfig({
    plans: mealPlans,
    filters: planFilters,
    selectedMealPlanId: activePlanId,
    loading: plansLoading,
    setSelectedMealPlanId: (id: string) => setSelectedMealPlanId(id),
    closeSelector,
    toCreateMealPlan: createPlan,
    onCreateFromTemplate: () => sheets.open({ type: 'templates' }),
    onCreateTemplate: () => toMealTemplateBuilder(),
    listHeader:
      mealPlans.length > 0 ? (
        <>
          <MealPlanFilterBar filters={planFilters} onChange={setPlanFilters} />
          {!plansHasResult && (
            <Text role="caption" tone="secondary">
              {plansLoading
                ? t('dataState.loading')
                : t('dataState.partialTitle')}
            </Text>
          )}
        </>
      ) : undefined,
  });

  const tabHeader: ScreenHeaderConfig = {
    variant: 'tab',
    title: t('labels.mealPlan'),
  };

  const guide = useMealPlanGuide({
    noPlans: mealPlans.length === 0 && plansState === 'empty',
    canEdit: permissions.canEdit,
    paused: sheets.active?.type === 'addMeal',
    onCreatePlan: offersPlanner ? planWeekInView : createPlan,
    onAddMeal: () => openAddMeal(),
  });

  const sheetsHost = (
    <MealPlanSheets
      sheets={sheets}
      plan={plan}
      figures={figures}
      permissions={permissions}
      items={itemHandlers}
      onPlanDinners={plansDinners ? planWeekInView : undefined}
    />
  );

  // Nothing held to show: the skeleton holds until the feed brings the plan,
  // not a calendar for one that may not exist.
  if (plansState === 'loading' || planState === 'loading') {
    return <MealPlanMainFallback testID={mealPlanTestIDs.screen} />;
  }

  // No plans on screen. Which of the three reasons it is decides what to show:
  // a failed or never-attempted fetch must not offer to create a plan, because
  // the person may already have the very plan they would be recreating.
  if (mealPlans.length === 0) {
    return (
      <Screen
        testID={mealPlanTestIDs.screen}
        header={tabHeader}
        scroll="list"
        gutter="none"
      >
        {plansState === 'error' || plansState === 'offline' ? (
          <DataStateView state={plansState} onRetry={handleRetryPlans} />
        ) : (
          <MealPlanEmptyState
            onCreatePlan={createPlan}
            onCreateFromTemplate={() => sheets.open({ type: 'templates' })}
            onPlanDinners={offersPlanner ? planWeekInView : undefined}
            measureMain={{
              ref: guide.createRef,
              onLayout: guide.measureCreate,
            }}
          />
        )}
        {sheetsHost}
        {guide.mark}
      </Screen>
    );
  }

  const offersPlannerHere = offersPlanner && permissions.canEdit;
  const headerActions: BarAction[] = [];
  if (activePlanId && !planUnavailable) {
    if (permissions.canGenerateShoppingList) {
      headerActions.push({
        icon: 'cart-outline',
        onPress: () => sheets.open({ type: 'shoppingList' }),
        accessibilityLabel: t('mealPlanMain.generateShoppingListLabel'),
      });
    }
    headerActions.push({
      icon: 'ellipsis-vertical',
      onPress: () => sheets.open({ type: 'settings' }),
      accessibilityLabel: t('mealPlanMain.planSettingsLabel'),
    });
  }

  return (
    <Screen
      testID={mealPlanTestIDs.screen}
      header={{
        ...tabHeader,
        title: activeMealPlan?.name ?? tabHeader.title,
        switchable: { onPress: handleOpenSelector },
        actions: headerActions,
      }}
      scroll="list"
      gutter="none"
    >
      {planUnavailable ? (
        <DataStateView state={planState} onRetry={handleRefresh} />
      ) : (
        <MealPlanDayView
          figures={figures}
          calendar={calendar}
          day={day}
          items={itemHandlers}
          onAddMeal={permissions.canEdit ? openAddMeal : undefined}
          onPlanDinners={offersPlannerHere ? planWeekInView : undefined}
          refreshing={refreshing}
          onRefresh={handleRefresh}
          onSetGoals={setGoals}
        />
      )}

      {sheetsHost}

      {/* Plan Selector */}
      <AnimatedItemSelector
        isVisible={selectorVisible}
        config={planConfig}
        onOpen={handleOverlayOpen}
        onClose={handleOverlayClose}
      />
      {guide.mark}
    </Screen>
  );
};
