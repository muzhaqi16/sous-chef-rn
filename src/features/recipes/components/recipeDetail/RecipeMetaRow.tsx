import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Icon, type IconName } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import type { RecipeDisplayData } from '#features/recipes/hooks/useRecipeData';
import {
  cookedSummary,
  type RecipeCooked,
} from '#features/recipes/utils/recipePageText';

function MetaItem({ icon, children }: { icon: IconName; children: string }) {
  return (
    <View style={styles.item}>
      <Icon name={icon} size="2xsPlus" tone="textSecondary" />
      <Text role="caption" tone="secondary">
        {children}
      </Text>
    </View>
  );
}

interface RecipeMetaRowProps {
  recipe: RecipeDisplayData;
  /** Left out where the recipe is only shown, as in a preview. */
  cooked?: RecipeCooked;
}

/** Servings, time and health, and how often the recipe was cooked. */
export const RecipeMetaRow: React.FC<RecipeMetaRowProps> = ({
  recipe,
  cooked,
}) => {
  const { t } = useTranslation('recipes');
  const healthScore =
    recipe.healthScore != null && !isNaN(recipe.healthScore)
      ? recipe.healthScore
      : null;
  const cookedLine = cooked ? cookedSummary(cooked, t) : null;
  // An empty row would still take a gap in the screen's stack.
  if (
    recipe.servings == null &&
    !recipe.readyInMinutes &&
    healthScore === null &&
    cookedLine === null
  ) {
    return null;
  }

  return (
    <View style={styles.row}>
      {recipe.servings != null && (
        <MetaItem icon="restaurant-outline">
          {t('labels.servingsCount', { count: recipe.servings })}
        </MetaItem>
      )}
      {!!recipe.readyInMinutes && (
        <MetaItem icon="time-outline">
          {t('labels.min', { count: recipe.readyInMinutes })}
        </MetaItem>
      )}
      {healthScore !== null && (
        <MetaItem icon="leaf-outline">
          {t('recipes.percentHealthy', {
            percent: Math.round(healthScore),
          })}
        </MetaItem>
      )}
      {/* Only a saved recipe keeps a count. */}
      {cookedLine !== null && (
        <MetaItem icon="checkmark-circle-outline">{cookedLine}</MetaItem>
      )}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: theme.spacing.md,
    rowGap: theme.spacing.xs,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
}));
