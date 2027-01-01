import React from 'react';
import { IconButton } from '#components/atoms/IconButton';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { MealPlanItemCard } from '#features/mealPlan/ui/MealPlanItemCard';
import { Text } from '#components/atoms/Text';
import type { MealType, PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import type { ServingNutrition } from '#entities/mealPlan/domain/planFigures';
import type { SwipeableRef } from '#components/organisms/SwipeableItem/types';
import { useTranslation } from '#i18n';
import { RowGroup } from '#components/atoms/RowGroup';
import { EmptyMealPlace } from './EmptyMealPlace';

interface MealTypeSectionProps {
  mealType: MealType;
  label: string;
  items: readonly PlannedMeal[];
  /** Whether cooking the meal took stock from the pantry, as the server last said. */
  pantryUpdated?: (mealId: string) => boolean;
  /** With no meal yet it holds a place that adds one, in place of its "+". */
  holdsPlace?: boolean;
  /** One serving of a meal, for its row to state. */
  servingNutrition?: (mealId: string) => ServingNutrition | null;
  onToggleCompleted?: (
    id: string,
    isCompleted: boolean,
    hasRecipe: boolean,
  ) => void;
  onItemPress?: (id: string) => void;
  onDeleteItem?: (id: string) => void;
  onAddMeal?: (mealType: MealType) => void;
  onSwipeableWillOpen?: (ref: SwipeableRef) => void;
  onSwipeableClose?: () => void;
}

export const MealTypeSection: React.FC<MealTypeSectionProps> = ({
  mealType,
  label,
  items,
  pantryUpdated,
  holdsPlace = false,
  servingNutrition,
  onToggleCompleted,
  onItemPress,
  onDeleteItem,
  onAddMeal,
  onSwipeableWillOpen,
  onSwipeableClose,
}) => {
  const { t } = useTranslation('mealPlan');
  const isPlace = holdsPlace && items.length === 0;
  const add = onAddMeal ? () => onAddMeal(mealType) : undefined;
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text role="bodyStrong">{label}</Text>
        {!!add && !isPlace && (
          <IconButton
            name="add"
            size="sm"
            tone="primary"
            pulled
            onPress={add}
            accessibilityLabel={t('labels.addNamed', { name: label })}
          />
        )}
      </View>

      {isPlace ? <EmptyMealPlace label={label} onAdd={add} /> : null}
      {items.length > 0 && (
        <RowGroup>
          {items.map(item => (
            <MealPlanItemCard
              key={item.id}
              item={item}
              pantryUpdated={pantryUpdated?.(item.id)}
              nutrition={servingNutrition?.(item.id)}
              onToggleCompleted={onToggleCompleted}
              onPress={onItemPress}
              onDelete={onDeleteItem}
              onSwipeableWillOpen={onSwipeableWillOpen}
              onSwipeableClose={onSwipeableClose}
            />
          ))}
        </RowGroup>
      )}
    </View>
  );
};

MealTypeSection.displayName = 'MealTypeSection';

const styles = StyleSheet.create(theme => ({
  section: {
    gap: theme.spacing.sm,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
}));
