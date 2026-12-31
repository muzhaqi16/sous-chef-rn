import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Text } from '#components/atoms/Text';
import type { RecipeDisplayData } from '#features/recipes/hooks/useRecipeData';
import { dietTagKeys } from '#features/recipes/utils/recipePageText';

/** The recipe's diet tags, from the provider's own data; none, nothing. */
export const RecipeDietTags: React.FC<{ recipe: RecipeDisplayData }> = ({
  recipe,
}) => {
  const { t } = useTranslation('recipes');
  const shown = dietTagKeys(recipe);
  if (shown.length === 0) return null;
  return (
    <View style={styles.tags}>
      {shown.map(label => (
        <View key={label} style={styles.tag}>
          <Text role="label" tone="onPrimaryLight">
            {t(label)}
          </Text>
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  tags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
  tag: {
    backgroundColor: theme.colors.primaryLight,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.radii.sm,
    borderCurve: 'continuous',
  },
}));
