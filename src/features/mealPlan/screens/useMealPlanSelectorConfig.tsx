import type { RefObject } from 'react';
import { useToday } from '#hooks/app/useToday';
import React from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { MEAL_PLAN_TYPE_LABEL_KEYS } from '#features/mealPlan/utils/mealPlanEnumLabels';
import { StyleSheet } from 'react-native-unistyles';
import { parseISO } from 'date-fns';
import { formatDateRange } from '#utils/formatters/date';
import { Icon } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import type {
  SelectorConfig,
  ItemSelectorRef,
} from '#components/organisms/AnimatedItemSelector/types';
import { SelectorItemContainer } from '#components/organisms/AnimatedItemSelector/SelectorItemContainer';
import type { MealPlan } from '#entities/mealPlan/domain/mealPlan';
import { useHomesRead } from '#features/home/hooks/useHomesRead';
import {
  filterMealPlans,
  hasMealPlanFilter,
  type MealPlanFilterState,
} from '#features/mealPlan/utils/mealPlanFilters';

/** What the selector lists and filters a plan by. */
type ListedPlan = Pick<
  MealPlan,
  | 'id'
  | 'name'
  | 'description'
  | 'planType'
  | 'startDate'
  | 'endDate'
  | 'homeId'
>;

interface UseMealPlanSelectorConfigOptions {
  /** Every plan the device holds. */
  plans: readonly ListedPlan[];
  filters: MealPlanFilterState;
  selectedMealPlanId?: string | null;
  loading: boolean;
  setSelectedMealPlanId: (id: string) => void;
  selectorRef: RefObject<ItemSelectorRef | null>;
  toCreateMealPlan: () => void;
  onCreateFromTemplate: () => void;
  onCreateTemplate: () => void;
  // Filter UI rendered above the plan list (search + type/active chips).
  listHeader?: React.ReactNode;
}

function formatPlanDateRange(startDate: string, endDate: string): string {
  return formatDateRange(parseISO(startDate), parseISO(endDate));
}

export function useMealPlanSelectorConfig(
  options: UseMealPlanSelectorConfigOptions,
): SelectorConfig<ListedPlan> {
  const { t } = useTranslation();
  const {
    plans,
    filters,
    selectedMealPlanId,
    loading,
    setSelectedMealPlanId,
    selectorRef,
    toCreateMealPlan,
    onCreateFromTemplate,
    onCreateTemplate,
    listHeader,
  } = options;
  const personalLabel = t('mealPlanSelector.personalSubtitle');
  const { homes } = useHomesRead();
  const homeNames = new Map((homes ?? []).map(home => [home.id, home.name]));

  const today = useToday();
  const mealPlans = hasMealPlanFilter(filters)
    ? filterMealPlans(plans, filters, today)
    : plans;

  const renderMealPlanItem = (
    item: ListedPlan,
    isSelected: boolean,
    onPress: () => void,
  ) => {
    return (
      <SelectorItemContainer
        state={isSelected ? 'selected' : 'default'}
        onPress={onPress}
      >
        <View style={styles.itemContent}>
          <Text role="bodyStrong">{item.name}</Text>
          <Text role="caption" tone="secondary" style={styles.itemSubtext}>
            {formatPlanDateRange(item.startDate, item.endDate)} ·{' '}
            {t(MEAL_PLAN_TYPE_LABEL_KEYS[item.planType])}
            {` · ${
              (item.homeId ? homeNames.get(item.homeId) : undefined) ??
              personalLabel
            }`}
          </Text>
        </View>
        {!!isSelected && <Icon name="checkmark" size="sm" tone="primary" />}
      </SelectorItemContainer>
    );
  };

  return {
    title: t('mealPlanSelector.title'),
    data: mealPlans,
    selectedId: selectedMealPlanId ?? undefined,
    onSelect: (id: string) => {
      setSelectedMealPlanId(id);
      selectorRef.current?.close();
    },
    displayProperty: 'name',
    loading,
    emptyMessage: t('mealPlanSelector.emptyMessage'),
    listHeader,
    renderCustomItem: renderMealPlanItem,
    actions: [
      {
        icon: 'add',
        label: t('labels.create'),
        onPress: () => {
          selectorRef.current?.close();
          toCreateMealPlan();
        },
      },
      {
        icon: 'copy-outline',
        label: t('mealPlanSelector.createFromTemplate'),
        onPress: () => {
          selectorRef.current?.close();
          onCreateFromTemplate();
        },
      },
      {
        icon: 'construct-outline',
        label: t('labels.newTemplate'),
        onPress: () => {
          selectorRef.current?.close();
          onCreateTemplate();
        },
      },
    ],
  };
}

const styles = StyleSheet.create(theme => ({
  itemContent: {
    flex: 1,
  },
  itemSubtext: {
    marginTop: theme.spacing['2xs'],
  },
}));
