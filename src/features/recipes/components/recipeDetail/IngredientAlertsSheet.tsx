import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Card } from '#components/atoms/Card';
import { Badge } from '#components/atoms/Badge';
import { Icon } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import { Button } from '#components/molecules/Button';
import type { HouseholdAlert } from '#domain/dietary';
import { HouseholdAlertList } from '#features/profile/ui/HouseholdAlertList';
import { HouseholdAlertsSheet } from '#features/profile/ui/HouseholdAlertsSheet';
import type { SubstituteOption } from '#features/recipes/hooks/useRecipeSubstitutes';
import { recipesTestIDs } from '#features/recipes/testIDs';

interface IngredientAlertsSheetProps {
  visible: boolean;
  ingredientName: string;
  /** Who in the household it affects. */
  alerts: HouseholdAlert[];
  /** The answer is from earlier: offline, it may be out of date. */
  stale: boolean;
  /** What can stand in for it; none offers no swaps. */
  options: SubstituteOption[];
  isAdded: boolean;
  /** Why the list takes no ingredient from the person. */
  addRefusal?: string;
  onAdd: () => void;
  onDismiss: () => void;
}

/**
 * A flagged ingredient, opened from its tile: each member it affects and how,
 * then what can stand in for it (each swap's parts in the amount the recipe
 * needs, what the pantry holds of them, how it changes the dish), then adding
 * it anyway. One sheet, so no second modal races the backdrop.
 */
export const IngredientAlertsSheet: React.FC<IngredientAlertsSheetProps> = ({
  visible,
  ingredientName,
  alerts,
  stale,
  options,
  isAdded,
  addRefusal,
  onAdd,
  onDismiss,
}) => {
  const { t } = useTranslation('recipes');

  return (
    <HouseholdAlertsSheet
      visible={visible}
      name={ingredientName}
      lead={t('recipes.ingredientAlerts.lead')}
      alerts={alerts}
      isStale={stale}
      onDismiss={onDismiss}
      testID={recipesTestIDs.ingredientSheet}
    >
      {options.length > 0 && (
        <View style={styles.list}>
          <Text role="heading" accessibilityRole="header">
            {t('recipes.substitutes.title', { name: ingredientName })}
          </Text>
          {options.map(option => (
            <Card
              key={option.id}
              style={styles.option}
              testID={recipesTestIDs.substituteOption(option.id)}
            >
              {option.stock !== 'none' && (
                <Badge variant={option.stock === 'all' ? 'success' : 'warning'}>
                  {option.stock === 'all'
                    ? t('recipes.substitutes.inPantry')
                    : t('recipes.substitutes.partlyInPantry')}
                </Badge>
              )}
              {option.parts.map(part => (
                <View key={part.key} style={styles.part}>
                  <Icon
                    name={
                      part.isInPantry ? 'checkmark-circle' : 'ellipse-outline'
                    }
                    size="sm"
                    tone={part.isInPantry ? 'success' : 'iconSecondary'}
                  />
                  <Text role="body" style={styles.partText}>
                    {part.text}
                  </Text>
                </View>
              ))}
              {!!option.per && (
                <Text role="caption" tone="secondary">
                  {t('recipes.substitutes.per', {
                    amount: option.per,
                    name: ingredientName,
                  })}
                </Text>
              )}
              {!!option.note && (
                <Text role="caption" tone="secondary">
                  {option.note}
                </Text>
              )}
              <HouseholdAlertList alerts={option.alerts} />
            </Card>
          ))}
        </View>
      )}
      <Button
        icon={isAdded ? 'checkmark' : 'add'}
        onPress={onAdd}
        disabled={isAdded}
        disabledReason={isAdded ? undefined : addRefusal}
        fullWidth
        testID={recipesTestIDs.ingredientSheetAdd}
      >
        {isAdded ? t('labels.added') : t('labels.addToShoppingList')}
      </Button>
    </HouseholdAlertsSheet>
  );
};

const styles = StyleSheet.create(theme => ({
  list: {
    gap: theme.spacing.sm,
  },
  option: {
    padding: theme.spacing.md,
    gap: theme.spacing.xs,
    alignItems: 'flex-start',
  },
  part: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  partText: {
    flexShrink: 1,
  },
}));
