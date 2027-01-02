import { deleteAction } from '#components/organisms/SwipeableItem/commonActions';
import { IconButton } from '#components/atoms/IconButton';
import { RowCard } from '#components/atoms/RowCard';
import React from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { Text } from '#components/atoms/Text';
import { SwipeableItem } from '#components/organisms/SwipeableItem/SwipeableItem';
import { ListItem } from '#components/molecules/ListItem';
import type { SwipeableRef } from '#components/organisms/SwipeableItem/types';
import { firstNonBlank } from '#domain/firstNonBlank';
import type { PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import type { ServingNutrition } from '#entities/mealPlan/domain/planFigures';
import { usePlannedRecipe } from '#features/mealPlan/hooks/usePlannedRecipe';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import {
  plannedMealDetails,
  plannedMealName,
  servingNutritionText,
} from '#features/mealPlan/utils/plannedMealText';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';

interface MealPlanItemCardProps {
  item: PlannedMeal;
  /** The meal it is, such as "Dinner", where no section heading says so. */
  mealTypeLabel?: string;
  /** The plan it is on, where meals of several show together. */
  planName?: string;
  /** Cooking it took stock from the pantry, as the server last said. */
  pantryUpdated?: boolean;
  /** One serving of it, stated under its details where the row has the room. */
  nutrition?: ServingNutrition | null;
  onToggleCompleted?: (
    id: string,
    isCompleted: boolean,
    hasRecipe: boolean,
  ) => void;
  onPress?: (id: string) => void;
  onDelete?: (id: string) => void;
  onSwipeableWillOpen?: (ref: SwipeableRef) => void;
  onSwipeableClose?: () => void;
}

export const MealPlanItemCard: React.FC<MealPlanItemCardProps> = ({
  item,
  mealTypeLabel,
  planName,
  pantryUpdated = false,
  nutrition,
  onToggleCompleted,
  onPress,
  onDelete,
  onSwipeableWillOpen,
  onSwipeableClose,
}) => {
  const { t } = useTranslation('mealPlan');
  const recipe = usePlannedRecipe(item.recipe?.id ?? null);
  const name = plannedMealName(item, recipe, t);
  const hasPantryDeductions = item.isCompleted && pantryUpdated;

  // Completion toggle: the row's leading control, beside its press, so the tap
  // toggles completion and never opens the meal.
  const checkboxElement = onToggleCompleted ? (
    <IconButton
      name={item.isCompleted ? 'checkmark-circle' : 'ellipse-outline'}
      size="md"
      tone={item.isCompleted ? 'success' : 'border'}
      onPress={() =>
        onToggleCompleted(item.id, item.isCompleted, !!item.recipe)
      }
      pulled
      accessibilityLabel={
        item.isCompleted ? t('a11y.markIncomplete') : t('a11y.markComplete')
      }
      testID={mealPlanTestIDs.itemCompleteToggle(item.id)}
    />
  ) : item.isCompleted ? (
    // Read-only: a done meal says so; an empty circle would read as a control.
    <Icon name="checkmark-circle" size="md" tone="success" />
  ) : undefined;

  const leftElement = <RowThumbnail uri={recipe.card?.imageUrl} />;

  const nutritionText = firstNonBlank(
    nutrition && servingNutritionText(nutrition, t),
  );
  const metaText = plannedMealDetails(
    // Stated once, by its serving where that holds them.
    { ...item, calories: nutrition?.calories == null ? item.calories : null },
    {
      mealTypeLabel,
      totalTimeMinutes: recipe.card?.totalTimeMinutes,
      planName,
    },
    t,
  );

  const subtitle =
    metaText || hasPantryDeductions ? (
      <>
        {!!metaText && (
          <Text role="caption" tone="secondary">
            {metaText}
          </Text>
        )}
        {!!hasPantryDeductions && (
          <View style={styles.pantryBadge}>
            <Icon name="leaf-outline" size="2xs" tone="success" />
            <Text role="label" style={styles.pantryBadgeText}>
              {t('mealPlanItem.pantryUpdated')}
            </Text>
          </View>
        )}
      </>
    ) : undefined;

  const accessibilityLabel = accessibilityLabelOf(
    name,
    item.isCompleted && t('labels.done'),
    metaText,
    nutritionText,
    hasPantryDeductions && t('mealPlanItem.pantryUpdated'),
  );
  const handlePress = onPress ? () => onPress(item.id) : undefined;

  // With nothing to swipe to it mounts no gesture, so it sits in any scroll host.
  if (!onDelete) {
    return (
      <RowCard>
        <ListItem
          checkboxElement={checkboxElement}
          leftElement={leftElement}
          title={name}
          titleNumberOfLines={1}
          subtitle={subtitle}
          note={nutritionText}
          isPurchased={item.isCompleted}
          onPress={handlePress}
          accessibilityLabel={accessibilityLabel}
        />
      </RowCard>
    );
  }

  return (
    <RowCard>
      <SwipeableItem
        itemId={item.id}
        accessibilityLabel={accessibilityLabel}
        onPress={handlePress}
        rightActions={[
          deleteAction(t('labels.delete'), () => onDelete(item.id)),
        ]}
        onSwipeableWillOpen={onSwipeableWillOpen}
        onSwipeableClose={onSwipeableClose}
      >
        {press => (
          <ListItem
            swipe={press}
            checkboxElement={checkboxElement}
            leftElement={leftElement}
            title={name}
            titleNumberOfLines={1}
            subtitle={subtitle}
            note={nutritionText}
            isPurchased={item.isCompleted}
          />
        )}
      </SwipeableItem>
    </RowCard>
  );
};

MealPlanItemCard.displayName = 'MealPlanItemCard';

const styles = StyleSheet.create(theme => ({
  pantryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    marginTop: theme.spacing.xs,
  },
  pantryBadgeText: {
    color: theme.colors.success,
  },
}));
