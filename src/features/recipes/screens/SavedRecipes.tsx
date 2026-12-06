import React, { useRef, useState } from 'react';
import { useTranslation } from '#i18n';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { StyleSheet } from 'react-native-unistyles';
import { SearchBar } from '#components/molecules/SearchBar';
import { kitTestIDs } from '#components/testIDs';
import {
  ChipScrollRow,
  type ChipOption,
} from '#components/molecules/ChipScrollRow';
import { FolderPicker } from '#features/recipes/components/FolderPicker';
import { TagPicker } from '#features/recipes/components/TagPicker';
import { DataStateView } from '#components/organisms/DataStateView';
import { useDataState } from '#hooks/data/useDataState';
import { SavedRecipeCard } from '#features/recipes/components/SavedRecipeCard';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { useScreenTransition } from '#hooks/performance/useScreenTransition';
import { useSavedRecipes } from '#features/recipes/screens/useSavedRecipes';
import type { SavedRecipeRow } from '#entities/recipe/savedRecipeRows.generated';
import { useLocalSearch } from '#hooks/search/useLocalSearch';
import { useRecipeFolders } from '#features/recipes/hooks/useRecipeFolders';
import { useRecipeTags } from '#features/recipes/screens/useRecipeTags';
import { useFolderActions } from '#features/recipes/hooks/useFolderActions';
import { PROTECTED_RECIPE_FOLDERS } from '#features/recipes/utils/folders';
import { useUnfavoriteRecipe } from '#features/recipes/hooks/useUnfavoriteRecipe';
import { FLASHLIST_DEFAULTS } from '#constants/flashListDefaults';
import { useFlashListPerformance } from '#hooks/performance/useFlashListPerformance';
import { useDataReferenceTracker } from '#hooks/performance/useDataReferenceTracker';
import { SubScreen } from '#components/templates/SubScreen';
import { useScreenListInset } from '#components/templates/useScreenListInset';
import { ListWithControls } from '#components/templates/ListWithControls';
import { PlainScrollRefreshControl } from '#components/atoms/themedComponents';
import { executeRefreshWithFinally } from '#utils/finallyHelpers';
import { recipesTestIDs } from '#features/recipes/testIDs';

const keyExtractor = (item: SavedRecipeRow) => item.id;
// Every row is the same component, so one recycling pool is correct.
const getItemType = () => 'item';

const SavedRecipesContent: React.FC = () => {
  useScreenTransition('SavedRecipes');
  const { t } = useTranslation();
  const { toRecipeDetail } = useAppNavigation();
  const listInset = useScreenListInset({ belowControls: true });
  const { unfavoriteRecipe } = useUnfavoriteRecipe();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [showFolderPicker, setShowFolderPicker] = useState(false);
  const [showTagPicker, setShowTagPicker] = useState(false);

  const {
    saves: recipes,
    loading,
    hasResult,
    skipped,
    refetch,
  } = useSavedRecipes();

  // Classified on the held set, not the filtered one: a search that matches
  // nothing is a different situation from no saves, and neither is the device
  // not holding them yet.
  const dataState = useDataState({
    loading,
    hasResult,
    skipped,
    isEmpty: recipes.length === 0,
  });

  const { folders, unavailable: foldersUnavailable } = useRecipeFolders();
  const { tags: availableTags } = useRecipeTags();
  const {
    renameFolder,
    deleteFolder,
    loading: folderActionLoading,
  } = useFolderActions();

  // Folder, tags AND search filter here, never in the cell: a cell returning
  // null keeps its layout slot.
  const filed = recipes.filter(
    saved =>
      (!selectedFolder || saved.folder === selectedFolder) &&
      (selectedTags.length === 0 ||
        selectedTags.some(tag => saved.tags.includes(tag))),
  );
  const filteredRecipes = useLocalSearch(filed, searchQuery, [
    saved => saved.recipe?.name,
    saved => saved.recipe?.description,
  ]);

  // Folder, tags or search can empty this list over a full library, where "you
  // haven't saved any recipes" would be false; `isEmpty` reads the UNFILTERED
  // list.
  const savedSearchTerm = searchQuery.trim();
  const emptyProps =
    recipes.length > 0
      ? {
          icon: 'search-outline',
          title: savedSearchTerm
            ? t('empty.noResultsFor', { query: savedSearchTerm })
            : t('empty.noResults'),
        }
      : {
          icon: 'bookmark-outline',
          title: t('recipes.savedRecipesEmptyTitle'),
          description: t('recipes.savedRecipesEmptyDescription'),
        };

  const flashListRef = useRef<FlashListRef<SavedRecipeRow>>(null);
  const perfCallbacks = useFlashListPerformance(flashListRef, {
    componentName: 'SavedRecipes',
    hasRealContent: filteredRecipes.length > 0,
    rowCount: filteredRecipes.length,
  });
  useDataReferenceTracker(
    filteredRecipes,
    'SavedRecipes.items',
    perfCallbacks.onDataReferenceChange,
  );

  // Clear all filters
  const handleClearFilters = () => {
    setSelectedFolder(null);
    setSelectedTags([]);
    setSearchQuery('');
  };

  const [refreshing, setRefreshing] = useState(false);
  const handleRefresh = () => executeRefreshWithFinally(refetch, setRefreshing);

  const handleRemoveRecipe = async (recipeId: string) => {
    await unfavoriteRecipe(recipeId);
  };

  const handleItemPress = (recipeId: string) => {
    toRecipeDetail({ recipeId });
  };

  type FilterChip = 'all' | 'folder' | 'tags';
  const testIDOf = (key: FilterChip) =>
    kitTestIDs.filterTab(recipesTestIDs.savedRecipesFilterTabPrefix, key);

  // All clears every filter; a folder or tag chip opens its picker, and shows
  // as selected while it filters.
  const filterOptions: ChipOption<FilterChip>[] = [
    {
      key: 'all',
      label: t('labels.all'),
      count: recipes.length,
      testID: testIDOf('all'),
    },
  ];
  if (folders.length > 0 || foldersUnavailable) {
    filterOptions.push({
      key: 'folder',
      label: selectedFolder ?? t('recipes.folders'),
      icon: 'folder',
      // Unread offline: no count, which would say none.
      ...(foldersUnavailable ? undefined : { count: folders.length }),
      testID: testIDOf('folder'),
    });
  }
  if (availableTags.length > 0) {
    filterOptions.push({
      key: 'tags',
      label:
        selectedTags.length > 0
          ? t('recipes.tagCount', { count: selectedTags.length })
          : t('labels.tags'),
      icon: 'pricetag-outline',
      count: availableTags.length,
      testID: testIDOf('tags'),
    });
  }

  const selectedFilters: FilterChip[] = [];
  if (selectedFolder) selectedFilters.push('folder');
  if (selectedTags.length > 0) selectedFilters.push('tags');

  const handleFilterPress = (key: FilterChip) => {
    if (key === 'folder') setShowFolderPicker(true);
    else if (key === 'tags') setShowTagPicker(true);
    else handleClearFilters();
  };

  // Shown when folders or tags are available.
  const FilterHeader =
    filterOptions.length > 1 ? (
      <ChipScrollRow<FilterChip>
        options={filterOptions}
        selected={selectedFilters.length > 0 ? selectedFilters : 'all'}
        onSelect={handleFilterPress}
        edgeFadeColor="background"
      />
    ) : null;

  const renderItem = ({ item }: { item: SavedRecipeRow }) => (
    <SavedRecipeCard
      saved={item}
      onPress={handleItemPress}
      onRemove={handleRemoveRecipe}
    />
  );

  return (
    <SubScreen
      title={t('recipes.savedRecipesTitle')}
      scroll="list"
      gutter="none"
    >
      <ListWithControls
        controls={
          <>
            <SearchBar
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder={t('recipes.savedRecipesSearchPlaceholder')}
            />
            {FilterHeader}
          </>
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
            keyExtractor={keyExtractor}
            getItemType={getItemType}
            renderItem={renderItem}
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

      {/* Folder Picker Modal */}
      <FolderPicker
        visible={showFolderPicker}
        folders={folders}
        unavailable={foldersUnavailable}
        selectedFolder={selectedFolder}
        onSelect={folder => {
          setSelectedFolder(folder);
          setShowFolderPicker(false);
        }}
        onCancel={() => setShowFolderPicker(false)}
        allowCreate={false}
        // This is the picker that offers rename and delete, so it is the one
        // that must say what those actions may not touch.
        protectedFolders={PROTECTED_RECIPE_FOLDERS}
        onRenameFolder={renameFolder}
        onDeleteFolder={deleteFolder}
        // The filter follows a folder renamed or deleted, picker left open.
        onSelectedFolderMoved={setSelectedFolder}
        folderActionLoading={folderActionLoading}
      />

      {/* Tag Picker Modal */}
      <TagPicker
        visible={showTagPicker}
        tags={availableTags}
        selectedTags={selectedTags}
        onSelect={setSelectedTags}
        onCancel={() => setShowTagPicker(false)}
      />
    </SubScreen>
  );
};

export const SavedRecipes: React.FC = () => {
  const { t } = useTranslation();
  const { goBack } = useAppNavigation();
  return (
    <HeldDataGate
      header={{ title: t('recipes.savedRecipesTitle'), back: goBack }}
    >
      <SavedRecipesContent />
    </HeldDataGate>
  );
};

const styles = StyleSheet.create(theme => ({
  listContent: {
    paddingHorizontal: theme.layout.pageGutter,
  },
}));
