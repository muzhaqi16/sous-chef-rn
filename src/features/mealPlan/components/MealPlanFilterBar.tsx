import React from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { Text } from '#components/atoms/Text';
import { SearchBar } from '#components/molecules/SearchBar';
import { Chip } from '#components/molecules/Chip';
import type { MealPlanType } from '#entities/mealPlan/domain/mealPlan';
import type { MealPlanFilterState } from '#features/mealPlan/utils/mealPlanFilters';

interface MealPlanFilterBarProps {
  filters: MealPlanFilterState;
  onChange: (next: MealPlanFilterState) => void;
  /** Why plans may be missing from the list under it. */
  note?: string;
}

export const MealPlanFilterBar: React.FC<MealPlanFilterBarProps> = ({
  filters,
  onChange,
  note,
}) => {
  const { t } = useTranslation('mealPlan');

  const togglePlanType = (planType: MealPlanType) =>
    onChange({
      ...filters,
      planType: filters.planType === planType ? null : planType,
    });

  return (
    <View style={styles.container}>
      <SearchBar
        value={filters.search}
        onChangeText={search => onChange({ ...filters, search })}
        placeholder={t('mealPlanSelector.searchPlaceholder')}
      />
      <View style={styles.chipRow}>
        <Chip
          label={t('mealPlanSelector.filterActive')}
          selected={filters.activeOnly}
          onPress={() =>
            onChange({ ...filters, activeOnly: !filters.activeOnly })
          }
        />
        <Chip
          label={t('mealPlan.weekly')}
          selected={filters.planType === 'WEEKLY'}
          onPress={() => togglePlanType('WEEKLY')}
        />
        <Chip
          label={t('mealPlan.monthly')}
          selected={filters.planType === 'MONTHLY'}
          onPress={() => togglePlanType('MONTHLY')}
        />
      </View>
      {!!note && (
        <Text role="caption" tone="secondary">
          {note}
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  container: {
    gap: theme.layout.stackGap,
    paddingBottom: theme.spacing.sm,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
}));
