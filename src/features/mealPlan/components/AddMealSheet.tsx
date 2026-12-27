import React, { useState, useRef } from 'react';
import { View } from 'react-native';
import { useTranslation, type TranslationKey } from '#i18n';
import { PrimaryActivityIndicator } from '#components/atoms/themedComponents';
import { RowGroup } from '#components/atoms/RowGroup';
import { TextLink } from '#components/atoms/TextLink';
import {
  ChipScrollRow,
  type ChipOption,
} from '#components/molecules/ChipScrollRow';
import { Text } from '#components/atoms/Text';
import { StyleSheet } from 'react-native-unistyles';
import { FlashList } from '@shopify/flash-list';
import { useBottomSheetScrollableCreator } from '@gorhom/bottom-sheet';
import {
  FLASHLIST_DEFAULTS,
  MVCP_DISABLED,
} from '#constants/flashListDefaults';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { useOpening } from '#hooks/ui/useOpening';
import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import { MEAL_TYPE_LABEL_KEYS } from '#features/mealPlan/utils/mealPlanEnumLabels';
import { MEAL_TYPE_ORDER } from '#domain/mealTypeOrder';
import { useYourRecipes } from '#features/recipes/screens/useYourRecipes';
import type { RecipeCard } from '#entities/recipe/domain/recipe';
import { SavedRecipeRow } from './SavedRecipeRow';
import { RecipePickerRow } from './RecipePickerRow';
import { RecipePreviewSheet } from './RecipePreviewSheet';
import { SearchBar, type SearchBarRef } from '#components/molecules/SearchBar';
import { MAX_RECIPE_QUERY_LENGTH } from '#domain/catalogRecipes';
import { useOpenCatalogRecipe } from '#features/recipes/hooks/useOpenCatalogRecipe';
import { useOpenedRecipeId } from '#features/recipes/store/openedCatalogRecipes';
import {
  MIN_QUERY_LENGTH,
  useRecipeTextSearch,
  type PickerDietTag,
  type PickerRecipe,
} from '#features/recipes/hooks/useRecipeTextSearch';
import { toastService } from '#services/toastService';
import { executeAsyncWithCleanup } from '#utils/finallyHelpers';
import { useLocalSearch } from '#hooks/search/useLocalSearch';
import { useNoMatchCopy } from '#hooks/search/useNoMatchCopy';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { EmptyState } from '#components/molecules/EmptyState';
import { DataStateView } from '#components/organisms/DataStateView';
import { useMealTypeNow } from '#features/mealPlan/hooks/useMealIsOver';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { useUnavailableReason } from '#store/useAppStore';

interface AddMealSheetProps {
  visible: boolean;
  onClose: () => void;
  initialMealType?: MealType;
  onAddRecipe: (recipeId: string, mealType: MealType) => void;
  onAddCustomMeal: (name: string, mealType: MealType) => void;
}

const DIET_TAG_LABEL_KEYS: Record<PickerDietTag, TranslationKey<'mealPlan'>> = {
  vegan: 'recipes.diet.VEGAN',
  vegetarian: 'recipes.diet.VEGETARIAN',
  glutenFree: 'recipes.diet.GLUTEN_FREE',
  dairyFree: 'recipes.dairyFree',
};

/** The recipe a row opened: a saved one, or a search result. */
type Previewed =
  | { source: 'saved'; recipeId: string; title: string; imageUrl?: string }
  | { source: 'search'; result: PickerRecipe };

// Every row is the same component, so one recycling pool is correct.
const getItemType = () => 'item';
const keyExtractor = (recipe: RecipeCard) => recipe.id;

type AddMealContentProps = Omit<AddMealSheetProps, 'visible'>;

/** One opening, on the meal asked for, with no search. */
const AddMealContent: React.FC<AddMealContentProps> = ({
  onClose,
  initialMealType,
  onAddRecipe,
  onAddCustomMeal,
}) => {
  const { t } = useTranslation('mealPlan');
  const unavailable = useUnavailableReason();

  // The meal asked for, else the one whose part of the day it is, until one
  // is picked.
  const mealTypeNow = useMealTypeNow();
  const [pickedMealType, setSelectedMealType] = useState<MealType | null>(
    initialMealType ?? null,
  );
  const selectedMealType = pickedMealType ?? mealTypeNow ?? 'DINNER';
  const [searchQuery, setSearchQuery] = useState('');
  const hasQuery = searchQuery.trim().length > 0;
  // A catalog search can be a metered Spoonacular call under a hard cap, so it
  // runs when the user asks; typing only narrows their own.
  const [searchedQuery, setSearchedQuery] = useState('');
  const catalogSearched =
    searchedQuery !== '' && searchedQuery === searchQuery.trim();
  const canSearchCatalog = searchQuery.trim().length >= MIN_QUERY_LENGTH;
  const {
    recipes: yourRecipes,
    dataState: yourRecipesState,
    refetch: readYourRecipesAgain,
  } = useYourRecipes();

  const {
    results: searchResults,
    searching: searchingApi,
    search: searchRecipes,
    clear: clearSearchResults,
    pick: pickSearchResult,
  } = useRecipeTextSearch();
  const [loadingItemKey, setLoadingItemKey] = useState<string | null>(null);
  const [previewed, setPreviewed] = useState<Previewed | null>(null);

  const { openCatalogRecipe } = useOpenCatalogRecipe();
  const BottomSheetScrollable = useBottomSheetScrollableCreator();

  const searchBarRef = useRef<SearchBarRef>(null);

  const handleSearchCatalog = () => {
    // The field's own value: the debounce may not have reported it yet.
    const text = searchBarRef.current?.getValue() ?? searchQuery;
    const trimmed = text.trim();
    if (trimmed.length < MIN_QUERY_LENGTH) return;
    setSearchQuery(text);
    setSearchedQuery(trimmed);
    searchRecipes(trimmed);
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    setSearchedQuery('');
    clearSearchResults();
  };

  const handleSelectRecipe = (recipeId: string) => {
    setPreviewed(null);
    onAddRecipe(recipeId, selectedMealType);
    onClose();
  };

  const handleAddCustomMeal = () => {
    // Read immediate value from ref to avoid debounce-lag edge case
    const trimmed = (searchBarRef.current?.getValue() ?? searchQuery).trim();
    if (!trimmed) return;
    onAddCustomMeal(trimmed, selectedMealType);
    onClose();
  };

  const handleSelectSearchResult = (item: PickerRecipe) => {
    const target = pickSearchResult(item);
    if ('recipeId' in target) {
      handleSelectRecipe(target.recipeId);
      return;
    }
    setLoadingItemKey(item.key);

    void executeAsyncWithCleanup(
      async () => {
        // Planning asks the API for whatever the recipe still lacks.
        const result = await openCatalogRecipe(target.catalog);
        if (!result.opened) {
          toastService.error(result.failure);
          return;
        }
        handleSelectRecipe(result.recipeId);
      },
      () => setLoadingItemKey(null),
      () => {
        toastService.error(t('addMealSheet.addRecipeFailed'));
      },
    );
  };

  // The preview opened a catalog recipe to show it, so its id is held.
  const previewedOpenedId = useOpenedRecipeId(
    previewed?.source === 'search' && 'catalog' in previewed.result.target
      ? previewed.result.target.catalog
      : undefined,
  );
  const handleAddPreviewed = () => {
    if (previewed?.source === 'saved') handleSelectRecipe(previewed.recipeId);
    else if (previewedOpenedId) handleSelectRecipe(previewedOpenedId);
    else if (previewed) handleSelectSearchResult(previewed.result);
  };

  // Filtering moved up from the row so the list's item count matches what is
  // actually rendered — a virtualized list can't absorb rows that return null.
  const filteredRecipes = useLocalSearch(yourRecipes, searchQuery, ['name']);
  // One of theirs the search also finds is listed once: with theirs when its
  // name matches, else with the results, which the API matches by more than
  // the name.
  const listedIds = new Set(filteredRecipes.map(recipe => recipe.id));
  const otherResults = catalogSearched
    ? searchResults.filter(
        item =>
          !('recipeId' in item.target) || !listedIds.has(item.target.recipeId),
      )
    : [];
  const searchingCatalog = catalogSearched && searchingApi;
  const noMatch = useNoMatchCopy(searchQuery.trim());

  const mealTypeOptions: ChipOption<MealType>[] = MEAL_TYPE_ORDER.map(type => ({
    key: type,
    label: t(MEAL_TYPE_LABEL_KEYS[type]),
  }));

  const previewedRecipe =
    previewed?.source === 'saved'
      ? {
          title: previewed.title,
          target: {
            recipeId: previewed.recipeId,
            row: { name: previewed.title, imageUrl: previewed.imageUrl },
          },
        }
      : previewed
      ? { title: previewed.result.title, target: previewed.result.target }
      : null;

  return (
    <View style={styles.content}>
      <View style={styles.controls}>
        {/* Meal type selector */}
        <ChipScrollRow
          options={mealTypeOptions}
          selected={selectedMealType}
          onSelect={setSelectedMealType}
          contentContainerStyle={styles.mealTypeContent}
          edgeFadeColor="surface"
        />

        {/* Search input */}
        <View style={styles.searchBarWrapper}>
          <SearchBar
            ref={searchBarRef}
            placeholder={t('addMealSheet.searchPlaceholder')}
            testID={mealPlanTestIDs.addMealSearchInput}
            onChangeText={setSearchQuery}
            onSubmitEditing={handleSearchCatalog}
            returnKeyType="search"
            onClear={handleClearSearch}
            isLoading={searchingCatalog}
            debounceMs={500}
            autoCapitalize="none"
            maxLength={MAX_RECIPE_QUERY_LENGTH}
          />
        </View>
      </View>

      {/* Only the rows of their recipes repeat; everything else is a fixed block
            above or below them, so header/footer cover it without a mixed
            item type. */}
      <FlashList
        renderScrollComponent={BottomSheetScrollable}
        data={filteredRecipes}
        maintainVisibleContentPosition={MVCP_DISABLED}
        keyExtractor={keyExtractor}
        getItemType={getItemType}
        renderItem={({ item }) => (
          <SavedRecipeRow
            recipe={item}
            onOpen={recipe =>
              setPreviewed({
                source: 'saved',
                recipeId: recipe.id,
                title: recipe.name,
                imageUrl: recipe.imageUrl,
              })
            }
            onAdd={handleSelectRecipe}
          />
        )}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        drawDistance={FLASHLIST_DEFAULTS.bottomSheet.drawDistance}
        maxItemsInRecyclePool={
          FLASHLIST_DEFAULTS.bottomSheet.maxItemsInRecyclePool
        }
        ListHeaderComponent={
          hasQuery || filteredRecipes.length > 0 ? (
            <View style={styles.listHeader}>
              {hasQuery ? (
                <TextLink
                  label={t('addMealSheet.addCustom', {
                    query: searchQuery.trim(),
                  })}
                  onPress={handleAddCustomMeal}
                />
              ) : null}
              {/* Shown whenever there are rows beneath it, searching or not.
                  During a search it separates their matches from the API
                  results that follow; with no matches there's no section to
                  label, so it drops out. */}
              {filteredRecipes.length > 0 ? (
                <SectionHeader variant="overline">
                  {t('addMealSheet.yourRecipes')}
                </SectionHeader>
              ) : null}
            </View>
          ) : null
        }
        ListFooterComponent={
          <View style={styles.listFooter}>
            {canSearchCatalog && !catalogSearched && !noMatch.heldOnly ? (
              <TextLink
                label={t('addMealSheet.searchAllRecipes', {
                  query: searchQuery.trim(),
                })}
                onPress={handleSearchCatalog}
              />
            ) : null}

            {hasQuery && unavailable && filteredRecipes.length > 0 ? (
              <Text role="caption" tone="secondary" align="center">
                {t(
                  unavailable === 'needsAccount'
                    ? 'errors.searchNeedsAccount'
                    : 'errors.offlineSearchUnavailable',
                )}
              </Text>
            ) : null}

            {hasQuery && searchingCatalog ? (
              <View style={styles.centeredSpinner}>
                <PrimaryActivityIndicator size="small" />
              </View>
            ) : null}

            {/* Additional search results */}
            {hasQuery && otherResults.length > 0 ? (
              <RowGroup>
                {otherResults.map(item => (
                  <RecipePickerRow
                    key={item.key}
                    title={item.title}
                    subtitle={[
                      item.subtitle,
                      ...item.dietTags.map(tag => t(DIET_TAG_LABEL_KEYS[tag])),
                    ]
                      .filter(Boolean)
                      .join(' • ')}
                    imageUrl={item.imageUrl}
                    onOpen={() =>
                      setPreviewed({ source: 'search', result: item })
                    }
                    onAdd={() => handleSelectSearchResult(item)}
                    adding={loadingItemKey === item.key}
                  />
                ))}
              </RowGroup>
            ) : null}

            {/* Theirs not held yet, unreadable, or none */}
            {!hasQuery ? (
              <DataStateView
                state={yourRecipesState}
                onRetry={() => {
                  void readYourRecipesAgain();
                }}
                empty={{
                  size: 'compact',
                  title: t('addMealSheet.noSavedRecipes'),
                  description: t('addMealSheet.typeANameInstead'),
                }}
              />
            ) : null}

            {hasQuery &&
            (catalogSearched || !canSearchCatalog || noMatch.heldOnly) &&
            filteredRecipes.length === 0 &&
            !searchingCatalog &&
            otherResults.length === 0 ? (
              <EmptyState
                size="compact"
                title={
                  noMatch.heldOnly ? noMatch.title : t('addMealSheet.noResults')
                }
                description={noMatch.description}
              />
            ) : null}
          </View>
        }
      />

      <RecipePreviewSheet
        recipe={previewedRecipe}
        adding={
          previewed?.source === 'search' &&
          loadingItemKey === previewed.result.key
        }
        onClose={() => setPreviewed(null)}
        onAdd={handleAddPreviewed}
      />
    </View>
  );
};

export const AddMealSheet: React.FC<AddMealSheetProps> = ({
  visible,
  ...content
}) => {
  const { t } = useTranslation('mealPlan');
  const opening = useOpening(visible);

  return (
    <Sheet
      mode="list"
      visible={visible}
      onDismiss={content.onClose}
      snapPoints={['65%', '85%']}
      // The search field sits low in a tall sheet; panning would cover it.
      modalOptions={{ android_keyboardInputMode: 'adjustResize' }}
      header={
        <SheetHeader title={t('labels.addAMeal')} onClose={content.onClose} />
      }
    >
      {opening ? <AddMealContent key={opening.id} {...content} /> : null}
    </Sheet>
  );
};

const styles = StyleSheet.create(theme => ({
  content: {
    flex: 1,
  },
  controls: {
    gap: theme.layout.stackGap,
  },
  mealTypeContent: {
    paddingHorizontal: theme.layout.pageGutter,
    paddingVertical: theme.spacing.xs,
  },
  searchBarWrapper: {
    paddingHorizontal: theme.layout.pageGutter,
  },
  // The lead-in is the list's content, so its rows scroll up to the search.
  listContent: {
    paddingHorizontal: theme.layout.pageGutter,
    paddingTop: theme.layout.stackGap,
    paddingBottom: theme.spacing.xl,
  },
  listHeader: {
    gap: theme.layout.stackGap,
    paddingBottom: theme.layout.stackGap,
  },
  listFooter: {
    gap: theme.layout.stackGap,
  },
  centeredSpinner: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: theme.spacing['3xl'],
  },
}));
