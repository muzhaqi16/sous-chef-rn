import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation, type TranslateFn } from '#i18n';
import { Icon, type IconName } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import type { RecipeDisplayData } from '#features/recipes/hooks/useRecipeData';
import { formatMonthDayYear } from '#utils/formatters/date';

/** The cooking history in one line; null before a first cook. */
function cookedSummary(
  { count, lastCookedAt }: RecipeCooked,
  t: TranslateFn<'recipes'>,
): string | null {
  if (count === 0) return null;
  if (!lastCookedAt) return t('recipes.cookedCount', { count });
  return t('recipes.cookedSummary', {
    count,
    date: formatMonthDayYear(new Date(lastCookedAt)),
  });
}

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

/** A recipe's cooking history; a cook is marked from the meal plan. */
interface RecipeCooked {
  count: number;
  lastCookedAt: string | null;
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
