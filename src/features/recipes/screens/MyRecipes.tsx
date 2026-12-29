import React, { useRef, useState } from 'react';
import { useTranslation } from '#i18n';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { StyleSheet } from 'react-native-unistyles';
import { SearchBar } from '#components/molecules/SearchBar';
import { DataStateView } from '#components/organisms/DataStateView';
import { useNoMatchCopy } from '#hooks/search/useNoMatchCopy';
import { useDeleteRecipe } from '#features/recipes/hooks/useDeleteRecipe';
import { MyRecipeCard } from '#features/recipes/components/MyRecipeCard';
import type { Recipe } from '#entities/recipe/domain/recipe';
import { alertService } from '#services/alertService';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { useRecipeManagement } from './useRecipeManagement';
import { useScreenTransition } from '#hooks/performance/useScreenTransition';
import {
  FLASHLIST_DEFAULTS,
  MVCP_DISABLED,
} from '#constants/flashListDefaults';
import { useFlashListPerformance } from '#hooks/performance/useFlashListPerformance';
import { useDataReferenceTracker } from '#hooks/performance/useDataReferenceTracker';
import { SubScreen } from '#components/templates/SubScreen';
import { useScreenListInset } from '#components/templates/useScreenListInset';
import { ListWithControls } from '#components/templates/ListWithControls';
import { PlainScrollRefreshControl } from '#components/atoms/themedComponents';
import { PaginationFooter } from '#components/atoms/PaginationFooter';
import { usePullToRefresh } from '#hooks/app/usePullToRefresh';
import { recipesTestIDs } from '#features/recipes/testIDs';

const keyExtractor = (item: Recipe) => item.id;
// Every row is the same component, so one recycling pool is correct.
const getItemType = () => 'item';

const MyRecipesContent: React.FC = () => {
  useScreenTransition('MyRecipes');
  const { t } = useTranslation('recipes');
  const { toRecipeDetail, toRecipeEdit, toRecipeCreate } = useAppNavigation();
  const listInset = useScreenListInset({ belowControls: true });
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

  // Instrumented like PantryContent/SortableList so this list reports
  // `flashlist_initial_load_ms` and blank-cell episodes instead of being
  // invisible to every metric we have.
  const flashListRef = useRef<FlashListRef<Recipe>>(null);
  const perfCallbacks = useFlashListPerformance(flashListRef, {
    componentName: 'MyRecipes',
    hasRealContent: filteredRecipes.length > 0,
    rowCount: filteredRecipes.length,
  });
  useDataReferenceTracker(
    filteredRecipes,
    'MyRecipes.items',
    perfCallbacks.onDataReferenceChange,
  );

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
  const handleDeleteRecipe = ({ id, name }: Recipe) => {
    alertService.alert(
      t('recipes.deleteRecipeA11y'),
      t('labels.areYouSureYouWantToDeleteThisCannotBeUndone', { name }),
      destructiveConfirm(t('labels.delete'), () => {
        void deleteRecipe(id);
      }),
    );
  };

  const { refreshing, onRefresh: handleRefresh } = usePullToRefresh(refetch);

  const renderItem = ({ item }: { item: Recipe }) => (
    <MyRecipeCard
      recipe={item}
      match={verdictOn(item.id)}
      onPress={handleItemPress}
      onEdit={handleEditRecipe}
      onDelete={() => handleDeleteRecipe(item)}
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
          <FlashList
            ref={flashListRef}
            CellRendererComponent={perfCallbacks.CellRendererComponent}
            onLoad={perfCallbacks.onLoad}
            onViewableItemsChanged={perfCallbacks.onViewableItemsChanged}
            onCommitLayoutEffect={perfCallbacks.onCommitLayoutEffect}
            data={filteredRecipes}
            maintainVisibleContentPosition={MVCP_DISABLED}
            keyExtractor={keyExtractor}
            getItemType={getItemType}
            renderItem={renderItem}
            ListFooterComponent={
              <PaginationFooter
                hasMore={!complete}
                isFetchingMore={!complete && !offline}
                itemCount={filteredRecipes.length}
                networkWithheld={offline}
              />
            }
            refreshControl={
              <PlainScrollRefreshControl
                refreshing={refreshing}
                onRefresh={handleRefresh}
              />
            }
            contentContainerStyle={[styles.listContent, listInset]}
            {...FLASHLIST_DEFAULTS.fullScreen}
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
