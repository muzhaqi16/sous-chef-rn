import React from 'react';
import { useTranslation } from '#i18n';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Text } from '#components/atoms/Text';
import { SegmentedControl } from '#components/molecules/SegmentedControl';
import type { RecipeStatus } from '#entities/recipe/domain/recipe';
import type {
  Cuisine,
  Difficulty,
} from '#entities/recipe/domain/recipeCategories';
import type { RecipeFormState } from '#features/recipes/types';
import { CuisineChips } from '#features/recipes/ui/CuisineChips';
import { useUsesWithoutAccount } from '#store/useAppStore';

interface RecipeCategoryFieldsProps {
  state: RecipeFormState;
  updateField: <K extends keyof RecipeFormState>(
    field: K,
    value: RecipeFormState[K],
  ) => void;
}

const DIFFICULTIES: Difficulty[] = [
  'VERY_EASY',
  'EASY',
  'MEDIUM',
  'HARD',
  'EXPERT',
];
const STATUSES: RecipeStatus[] = ['DRAFT', 'PUBLISHED'];

export const RecipeCategoryFields: React.FC<RecipeCategoryFieldsProps> = ({
  state,
  updateField,
}) => {
  const { t } = useTranslation('recipes');
  const withoutAccount = useUsesWithoutAccount();
  const formatDifficulty = (value: Difficulty) =>
    t(`recipes.difficultyLabel.${value}`);
  const formatStatus = (value: RecipeStatus) =>
    t(`recipes.recipeStatus.${value}`);
  const toggleCuisine = (cuisine: Cuisine) =>
    updateField(
      'cuisines',
      state.cuisines.includes(cuisine)
        ? state.cuisines.filter(c => c !== cuisine)
        : [...state.cuisines, cuisine],
    );
  return (
    <>
      {!!state.difficulty && (
        <SegmentedControl
          label={t('recipes.difficulty')}
          options={DIFFICULTIES}
          value={state.difficulty}
          onChange={v => updateField('difficulty', v)}
          formatLabel={formatDifficulty}
        />
      )}
      {!state.difficulty && (
        <SegmentedControl
          label={t('recipes.difficulty')}
          options={DIFFICULTIES}
          value={'MEDIUM'}
          onChange={v => updateField('difficulty', v)}
          formatLabel={formatDifficulty}
        />
      )}

      <View style={styles.cuisines}>
        <Text role="bodyStrong">{t('recipes.cuisine')}</Text>
        <CuisineChips selected={state.cuisines} onToggle={toggleCuisine} />
      </View>

      {/* A recipe in review was submitted: it sits on the publish side. With
          no account there is nobody to publish to. */}
      {withoutAccount ? null : (
        <SegmentedControl
          label={t('labels.status')}
          options={STATUSES}
          value={state.status === 'PENDING_REVIEW' ? 'PUBLISHED' : state.status}
          onChange={v => updateField('status', v)}
          formatLabel={formatStatus}
        />
      )}
    </>
  );
};

const styles = StyleSheet.create(theme => ({
  // A label over its control; the form spaces one field from the next.
  cuisines: {
    gap: theme.spacing.sm,
  },
}));
