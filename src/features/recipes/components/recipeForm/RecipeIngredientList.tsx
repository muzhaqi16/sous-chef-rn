import React from 'react';
import { IconButton } from '#components/atoms/IconButton';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { AppPressable } from '#components/atoms/AppPressable';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import type { IngredientFormState } from '#features/recipes/types';
import { Text } from '#components/atoms/Text';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { formatQuantityDisplay } from '#utils/formatQuantity';
import {
  RecipeFormSection,
  type RecipeFormSectionProps,
} from './RecipeFormSection';

interface RecipeIngredientListProps extends RecipeFormSectionProps {
  ingredients: IngredientFormState[];
  onEditIngredient: (ingredient: IngredientFormState) => void;
  onRemoveIngredient: (id: string) => void;
  onAddIngredient: () => void;
  /** Offers Paste ingredients; absent, the list shows only Add ingredient. */
  onPasteIngredients?: () => void;
}

/** "2 cups · sifted": the amount and the handling, whichever are stated. */
const rowDetail = (ingredient: IngredientFormState): string =>
  [
    ingredient.quantity === null
      ? ''
      : formatQuantityDisplay(ingredient.quantity, {
          symbol: ingredient.unitLabel,
        }),
    ingredient.preparation ?? '',
  ]
    .filter(part => part.trim() !== '')
    .join(' \u00B7 ');

export const RecipeIngredientList: React.FC<RecipeIngredientListProps> = ({
  ingredients,
  onEditIngredient,
  onRemoveIngredient,
  onAddIngredient,
  onPasteIngredients,
  error,
  ref,
}) => {
  const { t } = useTranslation('recipes');
  return (
    <RecipeFormSection
      ref={ref}
      title={t('recipes.ingredientsCount', { count: ingredients.length })}
      error={error}
    >
      {ingredients.map(ingredient => (
        // Remove sits beside the edit press, never in it: a press is one
        // accessible element, which would swallow the button.
        <View key={ingredient.id} style={styles.ingredientRow}>
          <AppPressable
            onPress={() => onEditIngredient(ingredient)}
            style={styles.ingredientPress}
          >
            <Text role="bodyStrong">
              {ingredient.name || t('recipes.unnamedIngredient')}
            </Text>
            <Text role="caption" tone="secondary" style={styles.ingredientMeta}>
              {[
                rowDetail(ingredient),
                ingredient.isOptional ? t('recipes.optionalSuffix') : '',
              ]
                .filter(part => part !== '')
                .join(' ')}
            </Text>
          </AppPressable>
          <IconButton
            name="close-circle"
            size="sm"
            tone="error"
            onPress={() => onRemoveIngredient(ingredient.id)}
            accessibilityLabel={t('a11y.removeNamed', {
              name: ingredient.name,
            })}
            pulled
          />
        </View>
      ))}
      <AppPressable onPress={onAddIngredient} style={styles.addButton}>
        <Icon name="add-circle-outline" size="sm" tone="primary" />
        <Text role="bodyStrong" tone="accent" style={styles.addText}>
          {t('recipes.addIngredient')}
        </Text>
      </AppPressable>
      {onPasteIngredients ? (
        <AppPressable
          onPress={onPasteIngredients}
          style={styles.addButton}
          testID={recipesTestIDs.pasteIngredientsButton}
        >
          <Icon name="clipboard-outline" size="sm" tone="primary" />
          <Text role="bodyStrong" tone="accent" style={styles.addText}>
            {t('recipes.pasteIngredients')}
          </Text>
        </AppPressable>
      ) : null}
    </RecipeFormSection>
  );
};

const styles = StyleSheet.create(theme => ({
  ingredientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: theme.spacing.md,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    marginBottom: theme.spacing.xs,
  },
  ingredientPress: {
    flex: 1,
    alignSelf: 'stretch',
    justifyContent: 'center',
    paddingVertical: theme.spacing.sm,
    paddingLeft: theme.spacing.md,
  },
  ingredientMeta: {
    marginTop: theme.spacing['2xs'],
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: theme.spacing.md,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.border,
    borderStyle: 'dashed',
    marginTop: theme.spacing.sm,
  },
  addText: {
    marginLeft: theme.spacing.sm,
  },
}));
