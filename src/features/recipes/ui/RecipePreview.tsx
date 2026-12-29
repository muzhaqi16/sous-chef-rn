import React, { useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { DataStateView } from '#components/organisms/DataStateView';
import { HERO_IMAGE_HEIGHT } from '#components/templates/CollapsingHeroDetail';
import type { RecipeIngredient } from '#entities/recipe/domain/recipe';
import { HouseholdAlertsSheet } from '#features/profile/ui/HouseholdAlertsSheet';
import { useRecipeData } from '#features/recipes/hooks/useRecipeData';
import { useRecipeDietaryAlerts } from '#features/recipes/hooks/useRecipeDietaryAlerts';
import type { RecipeTarget } from '#features/recipes/domain/recipeTarget';
import { useRecipeTarget } from '#features/recipes/hooks/useRecipeTarget';
import { DietaryCheckNote } from '#features/recipes/components/recipeDetail/DietaryCheckNote';
import { RecipeAbout } from '#features/recipes/components/recipeDetail/RecipeAbout';
import { RecipeDetailsNotice } from '#features/recipes/components/recipeDetail/RecipeDetailsNotice';
import { RecipeDietTags } from '#features/recipes/components/recipeDetail/RecipeDietTags';
import { RecipeEnrichment } from '#features/recipes/components/recipeDetail/RecipeEnrichment';
import { RecipeHeroImage } from '#features/recipes/components/recipeDetail/RecipeHeroImage';
import { RecipeIngredientsSection } from '#features/recipes/components/recipeDetail/RecipeIngredientsSection';
import { RecipeInstructions } from '#features/recipes/components/recipeDetail/RecipeInstructions';
import { RecipeMetaRow } from '#features/recipes/components/recipeDetail/RecipeMetaRow';
import { useRecipeLoadFailure } from '#features/recipes/components/recipeDetail/useRecipeLoadFailure';
import { RecipeDetailSkeleton } from '#features/recipes/components/skeletons/RecipeDetailSkeleton';

interface RecipePreviewProps {
  /** A held recipe by its id; a catalog one is opened first, as its page does. */
  target: RecipeTarget;
}

/**
 * A recipe as its page shows it, drawn by the page's own sections: its photo,
 * what it takes, its diet and nutrition, its ingredients with the household's
 * alerts, and its steps. Nothing in it acts on the recipe; its host does.
 */
export const RecipePreview: React.FC<RecipePreviewProps> = ({ target }) => {
  const { recipeId, failure, reopen } = useRecipeTarget(target);
  const { displayData, loading, error, backendRecipe, savedDetails, refetch } =
    useRecipeData({
      recipeId,
      hint: 'catalog' in target ? target.catalog : target.row,
      openFailure: recipeId ? null : failure,
    });
  const household = useRecipeDietaryAlerts(recipeId);
  // Kept after closing, so the sheet animates out full.
  const [flagged, setFlagged] = useState<{
    ingredient: RecipeIngredient;
    isOpen: boolean;
  } | null>(null);
  const retry = () => {
    void (recipeId ? refetch() : reopen());
  };
  const loadFailure = useRecipeLoadFailure({
    error,
    hasData: !!displayData,
    recipeId,
    hasRecipe: !!backendRecipe,
    onRetry: retry,
  });

  if (loading && !displayData) return <RecipeDetailSkeleton />;
  if (!displayData) {
    return (
      <DataStateView
        state={loadFailure.value}
        onRetry={retry}
        empty={loadFailure.empty}
      />
    );
  }

  return (
    <View style={styles.page}>
      {displayData.image ? (
        <RecipeHeroImage
          imageUrl={displayData.image}
          height={HERO_IMAGE_HEIGHT}
        />
      ) : null}
      <View style={styles.summary}>
        <RecipeMetaRow recipe={displayData} />
        <RecipeDietTags recipe={displayData} />
        <DietaryCheckNote
          check={household.check}
          flagged={household.flagged}
          breaksDiet={household.breaksDiet}
          restrictionsApply={household.restrictionsApply}
          onRetry={household.retry}
        />
        <RecipeDetailsNotice
          details={displayData.details}
          saved={!!savedDetails}
        />
      </View>
      <RecipeEnrichment
        caloriesPerServing={displayData.caloriesPerServing}
        nutrition={displayData.nutrition}
      />
      <RecipeAbout summary={displayData.summary} />
      {displayData.ingredients.length > 0 ? (
        <RecipeIngredientsSection
          ingredients={displayData.ingredients}
          household={household}
          onOpenFlagged={ingredient => setFlagged({ ingredient, isOpen: true })}
          compact
        />
      ) : null}
      <RecipeInstructions instructions={displayData.instructions} />
      <HouseholdAlertsSheet
        visible={!!flagged?.isOpen}
        name={flagged?.ingredient.name ?? ''}
        alerts={flagged ? household.alertsFor(flagged.ingredient.id) : []}
        isStale={household.check === 'stale'}
        onDismiss={() =>
          setFlagged(current => current && { ...current, isOpen: false })
        }
      />
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  page: {
    gap: theme.layout.sectionGap,
  },
  summary: {
    gap: theme.layout.stackGap,
  },
}));
