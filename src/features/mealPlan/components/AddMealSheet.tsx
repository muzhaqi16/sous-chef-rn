import React, { useState, useRef } from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { ThemedActivityIndicator } from '#components/atoms/themedComponents';
import { RowGroup } from '#components/atoms/RowGroup';
import { TextLink } from '#components/atoms/TextLink';
import {
  ChipScrollRow,
  type ChipOption,
} from '#components/molecules/ChipScrollRow';
import { Text } from '#components/atoms/Text';
import { StyleSheet } from 'react-native-unistyles';
import { FlashList } from '@shopify/flash-list';
import { BottomSheetScrollable } from '#components/atoms/BottomSheetScrollable';
import {
  FLASHLIST_DEFAULTS,
  MVCP_DISABLED,
} from '#constants/flashListDefaults';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { useOpening } from '#hooks/ui/useOpening';
import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import {
  DIET_TAG_LABEL_KEYS,
  MEAL_TYPE_LABEL_KEYS,
} from '#features/mealPlan/utils/mealPlanEnumLabels';
import { fromDateKey } from '#domain/dateKey';
import { MEAL_TYPE_ORDER } from '#domain/mealTypeOrder';
import { formatWeekdayMonthDay } from '#utils/formatters/date';
import type { RecipeCard } from '#entities/recipe/domain/recipe';
import { SavedRecipeRow } from './SavedRecipeRow';
import { RecipePickerRow } from './RecipePickerRow';
import { RecipePreviewSheet } from './RecipePreviewSheet';
import { SearchBar, type SearchBarRef } from '#components/molecules/SearchBar';
import { MAX_RECIPE_QUERY_LENGTH } from '#domain/catalogRecipes';
import { useRecipePicker } from '#features/recipes/hooks/useRecipePicker';
import { useOpenedRecipeId } from '#features/recipes/store/openedCatalogRecipes';
import type { PickerRecipe } from '#features/recipes/hooks/useRecipeTextSearch';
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
  /** The day it adds to, as a `YYYY-MM-DD` key; absent where a meal has none. */
  day?: string;
  onAddRecipe: (recipeId: string, mealType: MealType) => void;
  onAddCustomMeal: (name: string, mealType: MealType) => void;
}

/** The recipe a row opened: a saved one, or a search result. */
type Previewed =
  | { source: 'saved'; recipeId: string; title: string; imageUrl?: string }
  | { source: 'search'; result: PickerRecipe };

// Every row is the same component, so one recycling pool is correct.
const getItemType = () => 'item';
const keyExtractor = (recipe: RecipeCard) => recipe.id;

type AddMealContentProps = Omit<AddMealSheetProps, 'visible' | 'day'>;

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
  const selectedMealType = pickedMealType ?? mealTypeNow;
  const {
    words,
    setQuery,
    searchAll,
    clearSearch,
    yours,
    yoursState,
    readYoursAgain,
    others,
    canSearchAll,
    searchingAll,
    noMatch,
    openingKey,
    withRecipeId,
  } = useRecipePicker();
  const hasQuery = words !== '';
  const [previewed, setPreviewed] = useState<Previewed | null>(null);

  const searchBarRef = useRef<SearchBarRef>(null);
  // The field's own value: the debounce may not have reported it yet.
  const typed = () => searchBarRef.current?.getValue();
  const handleSearchAll = () => searchAll(typed());

  const handleSelectRecipe = (recipeId: string) => {
    setPreviewed(null);
    onAddRecipe(recipeId, selectedMealType);
    onClose();
  };

  const handleAddCustomMeal = () => {
    const name = typed()?.trim() ?? words;
    if (!name) return;
    onAddCustomMeal(name, selectedMealType);
    onClose();
  };

  const handleSelectSearchResult = (item: PickerRecipe) => {
    void withRecipeId(item, handleSelectRecipe);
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
            onChangeText={setQuery}
            onSubmitEditing={handleSearchAll}
            returnKeyType="search"
            onClear={clearSearch}
            isLoading={searchingAll}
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
        data={yours}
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
        showsVerticalScrollIndicator={false}
        drawDistance={FLASHLIST_DEFAULTS.bottomSheet.drawDistance}
        maxItemsInRecyclePool={
          FLASHLIST_DEFAULTS.bottomSheet.maxItemsInRecyclePool
        }
        ListHeaderComponent={
          hasQuery || yours.length > 0 ? (
            <View style={styles.listHeader}>
              {hasQuery ? (
                <TextLink
                  label={t('addMealSheet.addCustom', {
                    query: words,
                  })}
                  onPress={handleAddCustomMeal}
                />
              ) : null}
              {/* Shown whenever there are rows beneath it, searching or not.
                  During a search it separates their matches from the API
                  results that follow; with no matches there's no section to
                  label, so it drops out. */}
              {yours.length > 0 ? (
                <SectionHeader variant="overline">
                  {t('addMealSheet.yourRecipes')}
                </SectionHeader>
              ) : null}
            </View>
          ) : null
        }
        ListFooterComponent={
          <View style={styles.listFooter}>
            {canSearchAll ? (
              <TextLink
                label={t('addMealSheet.searchAllRecipes', {
                  query: words,
                })}
                onPress={handleSearchAll}
              />
            ) : null}

            {hasQuery && unavailable && yours.length > 0 ? (
              <Text role="caption" tone="secondary" align="center">
                {t(
                  unavailable === 'needsAccount'
                    ? 'errors.searchNeedsAccount'
                    : 'errors.offlineSearchUnavailable',
                )}
              </Text>
            ) : null}

            {hasQuery && searchingAll ? (
              <View style={styles.centeredSpinner}>
                <ThemedActivityIndicator size="small" />
              </View>
            ) : null}

            {/* Additional search results */}
            {hasQuery && others.length > 0 ? (
              <RowGroup>
                {others.map(item => (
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
                    adding={openingKey === item.key}
                  />
                ))}
              </RowGroup>
            ) : null}

            {/* Theirs not held yet, unreadable, or none */}
            {!hasQuery ? (
              <DataStateView
                state={yoursState}
                onRetry={() => {
                  void readYoursAgain();
                }}
                empty={{
                  size: 'compact',
                  title: t('addMealSheet.noSavedRecipes'),
                  description: t('addMealSheet.typeANameInstead'),
                }}
              />
            ) : null}

            {hasQuery &&
            !canSearchAll &&
            yours.length === 0 &&
            !searchingAll &&
            others.length === 0 ? (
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
          previewed?.source === 'search' && openingKey === previewed.result.key
        }
        onClose={() => setPreviewed(null)}
        onAdd={handleAddPreviewed}
      />
    </View>
  );
};

export const AddMealSheet: React.FC<AddMealSheetProps> = ({
  visible,
  day,
  ...content
}) => {
  const { t } = useTranslation('mealPlan');
  const opening = useOpening(visible, day);
  const title = opening?.payload
    ? t('addMealSheet.addToDay', {
        day: formatWeekdayMonthDay(fromDateKey(opening.payload)),
      })
    : t('labels.addAMeal');

  return (
    <Sheet
      mode="list"
      visible={visible}
      onDismiss={content.onClose}
      snapPoints={['65%', '85%']}
      // The search field sits low in a tall sheet; panning would cover it.
      modalOptions={{ android_keyboardInputMode: 'adjustResize' }}
      header={<SheetHeader title={title} onClose={content.onClose} />}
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
