import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation, type TranslationKey } from '#i18n';
import { Text } from '#components/atoms/Text';
import type { RecipeDisplayData } from '#features/recipes/hooks/useRecipeData';

type DietFlag = 'vegetarian' | 'vegan' | 'glutenFree' | 'dairyFree';

const DIET_FLAGS: readonly {
  flag: DietFlag;
  label: TranslationKey<'recipes'>;
}[] = [
  { flag: 'vegetarian', label: 'labels.vegetarian' },
  { flag: 'vegan', label: 'labels.vegan' },
  { flag: 'glutenFree', label: 'recipes.diet.GLUTEN_FREE' },
  { flag: 'dairyFree', label: 'recipes.dairyFree' },
];

/** The recipe's diet tags, from the provider's own data; none, nothing. */
export const RecipeDietTags: React.FC<{ recipe: RecipeDisplayData }> = ({
  recipe,
}) => {
  const { t } = useTranslation('recipes');
  const shown = DIET_FLAGS.filter(({ flag }) => recipe[flag] === true);
  if (shown.length === 0) return null;
  return (
    <View style={styles.tags}>
      {shown.map(({ flag, label }) => (
        <View key={flag} style={styles.tag}>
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
