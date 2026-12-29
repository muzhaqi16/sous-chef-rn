import React, { useState } from 'react';
import { useTranslation } from '#i18n';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { StyleSheet } from 'react-native-unistyles';
import { SearchBar } from '#components/molecules/SearchBar';
import { DataStateView } from '#components/organisms/DataStateView';
import { useNoMatchCopy } from '#hooks/search/useNoMatchCopy';
import { useDeleteRecipe } from '#features/recipes/hooks/useDeleteRecipe';
import { MyRecipeCard } from '#features/recipes/components/MyRecipeCard';
import {
  RecipeCardList,
  type ListedCard,
} from '#features/recipes/components/RecipeCardList';
import type { Recipe } from '#entities/recipe/domain/recipe';
import { alertService } from '#services/alertService';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { useRecipeManagement } from './useRecipeManagement';
import { useScreenTransition } from '#hooks/performance/useScreenTransition';
import { SubScreen } from '#components/templates/SubScreen';
import { ListWithControls } from '#components/templates/ListWithControls';
import { PaginationFooter } from '#components/atoms/PaginationFooter';
import { usePullToRefresh } from '#hooks/app/usePullToRefresh';
import { recipesTestIDs } from '#features/recipes/testIDs';

const keyExtractor = (item: Recipe) => item.id;

const MyRecipesContent: React.FC = () => {
  useScreenTransition('MyRecipes');
  const { t } = useTranslation('recipes');
  const { toRecipeDetail, toRecipeEdit, toRecipeCreate } = useAppNavigation();
  const [searchQuery, setSearchQuery] = useState('');

  const {
    recipes: filteredRecipes,
    verdictOn,
    isEmpty,
    complete,
    offline,
    dataState,
    refetch,
  } = useRecipeManagement(searchQuery);

  // Once the device holds every recipe the person wrote, no match is the answer.
  const noMatch = useNoMatchCopy(searchQuery.trim(), complete);

  // A search matching nothing is not an empty library: `isEmpty` reads the
  // UNFILTERED list, so this branch keeps a non-matching query off both a blank
  // list and "create your first recipe".
  const emptyProps = !isEmpty
    ? { icon: 'search-outline', title: noMatch.title }
    : {
        icon: 'create-outline',
        title: t('recipes.myRecipesEmptyTitle'),
        description: t('recipes.myRecipesEmptyDescription'),
        action: {
          label: t('recipes.createRecipe'),
          onPress: () => toRecipeCreate(),
        },
      };

  const { deleteRecipe } = useDeleteRecipe();

  const handleItemPress = (id: string) => {
    toRecipeDetail({ recipeId: id });
  };

  const handleEditRecipe = (id: string) => {
    toRecipeEdit({ recipeId: id });
  };

  // A refused removal is reported, and its row comes back with it.
  const askToDelete = (
    { id, name }: Recipe,
    onRemove: ListedCard['onRemove'],
  ) => {
    alertService.alert(
      t('recipes.deleteRecipeA11y'),
      t('labels.areYouSureYouWantToDeleteThisCannotBeUndone', { name }),
      destructiveConfirm(t('labels.delete'), () => {
        onRemove(() => {
          void deleteRecipe(id);
        });
      }),
    );
  };

  const { refreshing, onRefresh: handleRefresh } = usePullToRefresh(refetch);

  const renderCard = (recipe: Recipe, listed: ListedCard) => (
    <MyRecipeCard
      recipe={recipe}
      match={verdictOn(recipe.id)}
      onPress={handleItemPress}
      onEdit={handleEditRecipe}
      onDelete={() => askToDelete(recipe, listed.onRemove)}
      onSwipeableWillOpen={listed.onSwipeableWillOpen}
    />
  );

  return (
    <SubScreen
      testID={recipesTestIDs.myRecipesScreen}
      title={t('recipes.myRecipesTitle')}
      scroll="list"
      gutter="none"
    >
      <ListWithControls
        controls={
          <SearchBar
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder={t('recipes.myRecipesSearchPlaceholder')}
          />
        }
      >
        {dataState !== 'ready' || filteredRecipes.length === 0 ? (
          <DataStateView
            state={dataState === 'ready' ? 'empty' : dataState}
            onRetry={handleRefresh}
            empty={emptyProps}
          />
        ) : (
          <RecipeCardList
            name="MyRecipes"
            rows={filteredRecipes}
            keyOf={keyExtractor}
            renderCard={renderCard}
            contentStyle={styles.listContent}
            refreshing={refreshing}
            onRefresh={handleRefresh}
            footer={
              <PaginationFooter
                hasMore={!complete}
                isFetchingMore={!complete && !offline}
                itemCount={filteredRecipes.length}
                networkWithheld={offline}
              />
            }
          />
        )}
      </ListWithControls>
    </SubScreen>
  );
};

export const MyRecipes: React.FC = () => {
  const { t } = useTranslation('recipes');
  const { goBack } = useAppNavigation();
  return (
    <HeldDataGate
      header={{ title: t('recipes.myRecipesTitle'), back: goBack }}
      testID={recipesTestIDs.myRecipesScreen}
    >
      <MyRecipesContent />
    </HeldDataGate>
  );
};

const styles = StyleSheet.create(theme => ({
  listContent: {
    paddingHorizontal: theme.layout.pageGutter,
  },
}));
