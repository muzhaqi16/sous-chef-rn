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
import type { EmptyStateProps } from '#components/molecules/EmptyState';
import { DataStateView } from '#components/organisms/DataStateView';
import { MatchServingsSheet } from '#features/recipes/components/MatchServingsSheet';
import { SavedMatchNote } from '#features/recipes/components/SavedMatchNote';
import { SavedRecipeCard } from '#features/recipes/components/SavedRecipeCard';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { useScreenTransition } from '#hooks/performance/useScreenTransition';
import { useSavedMatching } from '#features/recipes/screens/useSavedMatching';
import { useSavedRecipes } from '#features/recipes/screens/useSavedRecipes';
import type { SavedRecipeListing } from '#entities/recipe/domain/recipe';
import type { SavedMatchMode } from '#features/recipes/domain/pantryMatch';
import { useLocalSearch } from '#hooks/search/useLocalSearch';
import { useRecipeFolders } from '#features/recipes/hooks/useRecipeFolders';
import { useRecipeTags } from '#features/recipes/screens/useRecipeTags';
import { useFolderActions } from '#features/recipes/hooks/useFolderActions';
import { PROTECTED_RECIPE_FOLDERS } from '#features/recipes/utils/folders';
import { useUnfavoriteRecipe } from '#features/recipes/hooks/useUnfavoriteRecipe';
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
import { usePullToRefresh } from '#hooks/app/usePullToRefresh';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { useUsesWithoutAccount } from '#store/useAppStore';

const keyExtractor = (item: SavedRecipeListing) => item.id;
// Every row is the same component, so one recycling pool is correct.
const getItemType = () => 'item';

const SavedRecipesContent: React.FC = () => {
  useScreenTransition('SavedRecipes');
  const { t } = useTranslation('recipes');
  const withoutAccount = useUsesWithoutAccount();
  const { toRecipeDetail } = useAppNavigation();
  const listInset = useScreenListInset({ belowControls: true });
  const { unfavoriteRecipe } = useUnfavoriteRecipe();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [showFolderPicker, setShowFolderPicker] = useState(false);
  const [showTagPicker, setShowTagPicker] = useState(false);
  const [showServings, setShowServings] = useState(false);

  const { saves: recipes, dataState, refetch } = useSavedRecipes();

  const { folders, unavailable: foldersUnavailable } = useRecipeFolders();
  const { tags: availableTags } = useRecipeTags();
  const {
    renameFolder,
    deleteFolder,
    running: folderAction,
  } = useFolderActions();

  // Folder, tags AND search filter here, never in the cell: a cell returning
  // null keeps its layout slot.
  const filed = recipes.filter(
    saved =>
      (!selectedFolder || saved.folder === selectedFolder) &&
      (selectedTags.length === 0 ||
        selectedTags.some(tag => saved.tags.includes(tag))),
  );
  const listed = useLocalSearch(filed, searchQuery, [
    saved => saved.recipe?.name,
    saved => saved.recipe?.description,
  ]);
  const matching = useSavedMatching(recipes, listed);
  const filteredRecipes = matching.shown;

  // Folder, tags or search can empty this list over a full library, where "you
  // haven't saved any recipes" would be false; `isEmpty` reads the UNFILTERED
  // list.
  const savedSearchTerm = searchQuery.trim();
  const emptyProps = (): EmptyStateProps => {
    if (recipes.length === 0) {
      return {
        icon: 'bookmark-outline',
        title: t('recipes.savedRecipesEmptyTitle'),
        description: t(
          withoutAccount
            ? 'recipes.savedRecipesEmptyWithoutAccount'
            : 'recipes.savedRecipesEmptyDescription',
        ),
      };
    }
    // The other filters left some, so the pantry is what left none.
    if (matching.mode && listed.length > 0) {
      return {
        icon: 'restaurant-outline',
        title: t('recipes.noSavedMatchTitle'),
        description: t('recipes.noSavedMatchDescription', {
          pantry: matching.pantryName,
        }),
        action: {
          label: t('recipes.showAllSaved'),
          variant: 'outline',
          onPress: () => matching.pickMode(null),
          testID: recipesTestIDs.savedMatchShowAll,
        },
      };
    }
    return {
      icon: 'search-outline',
      title: savedSearchTerm
        ? t('empty.noResultsFor', { query: savedSearchTerm })
        : t('empty.noResults'),
    };
  };

  // With the saves held and some left by the other filters, the matches say why
  // none is listed: still being read, failed, offline, or truly none.
  const narrowedState =
    matching.mode && listed.length > 0 ? matching.dataState : 'empty';
  const emptyState = dataState === 'ready' ? narrowedState : dataState;
  const matchingOffline = narrowedState === 'offline' && !withoutAccount;
  const matchingStopped = matchingOffline || narrowedState === 'error';
  // With none listed, the state in the list's place offers the retry.
  const partlyChecked = matching.failed && filteredRecipes.length > 0;
  // Under All the cards speak for themselves, until something needs saying.
  const noted =
    matching.mode !== null || matching.servings !== null || partlyChecked;

  const flashListRef = useRef<FlashListRef<SavedRecipeListing>>(null);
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
    matching.pickMode(null);
  };

  const { refreshing, onRefresh: handleRefresh } = usePullToRefresh(() => {
    matching.readAgain();
    return refetch();
  });

  const handleRemoveRecipe = async (recipeId: string) => {
    await unfavoriteRecipe(recipeId);
  };

  const handleItemPress = (recipeId: string) => {
    toRecipeDetail({ recipeId });
  };

  type FilterChip = 'all' | SavedMatchMode | 'folder' | 'tags';
  const testIDOf = (key: FilterChip) =>
    kitTestIDs.filterTab(recipesTestIDs.savedRecipesFilterTabPrefix, key);

  // All clears every filter; a pantry chip is on or off; a folder or tag chip
  // opens its picker, and shows as selected while it filters.
  const filterOptions: ChipOption<FilterChip>[] = [
    {
      key: 'all',
      label: t('labels.all'),
      count: recipes.length,
      testID: testIDOf('all'),
    },
  ];
  if (matching.offered) {
    filterOptions.push(
      {
        key: 'canMake',
        label: t('recipes.canMake'),
        testID: testIDOf('canMake'),
      },
      {
        key: 'missingFew',
        label: t('recipes.missingFew'),
        testID: testIDOf('missingFew'),
      },
    );
  }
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

  const selectedFilters: FilterChip[] = matching.mode ? [matching.mode] : [];
  if (selectedFolder) selectedFilters.push('folder');
  if (selectedTags.length > 0) selectedFilters.push('tags');

  const handleFilterPress = (key: FilterChip) => {
    if (key === 'folder') setShowFolderPicker(true);
    else if (key === 'tags') setShowTagPicker(true);
    else if (key === 'all') handleClearFilters();
    else matching.pickMode(key === matching.mode ? null : key);
  };

  // Shown when it offers more than All.
  const FilterHeader =
    filterOptions.length > 1 ? (
      <ChipScrollRow<FilterChip>
        options={filterOptions}
        selected={selectedFilters.length > 0 ? selectedFilters : 'all'}
        onSelect={handleFilterPress}
        edgeFadeColor="background"
      />
    ) : null;

  const renderItem = ({ item }: { item: SavedRecipeListing }) => (
    <SavedRecipeCard
      saved={item}
      match={matching.verdictOn(item.recipeId)}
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
            {matching.offered && noted ? (
              <SavedMatchNote
                pantryName={matching.pantryName}
                servings={matching.servings}
                onChangeServings={() => setShowServings(true)}
                offline={matchingOffline}
                reading={matching.reading}
                failed={partlyChecked}
                onRetry={matching.readAgain}
                unsureCount={matching.unsureCount}
                onShowAll={
                  matchingStopped ? () => matching.pickMode(null) : undefined
                }
              />
            ) : null}
          </>
        }
      >
        {dataState !== 'ready' || filteredRecipes.length === 0 ? (
          <DataStateView
            state={emptyState}
            onRetry={handleRefresh}
            empty={emptyProps()}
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
            maintainVisibleContentPosition={MVCP_DISABLED}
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
        folderAction={folderAction}
      />

      <MatchServingsSheet
        visible={showServings}
        servings={matching.servings}
        onPick={matching.setServings}
        onClose={() => setShowServings(false)}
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
  const { t } = useTranslation('recipes');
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
