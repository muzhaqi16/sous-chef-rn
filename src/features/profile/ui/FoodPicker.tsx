import React, { useEffect } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Text } from '#components/atoms/Text';
import { SearchBar } from '#components/molecules/SearchBar';
import type { CatalogFood } from '#features/profile/domain/catalogFood';
import { profileTestIDs } from '#features/profile/testIDs';
import { FoodPickerRow } from './FoodPickerRow';
import { useFoodSearch } from './useFoodSearch';
import { RowGroup } from '#components/atoms/RowGroup';

/** The API allows 30 food searches a minute, so the field waits for typing to pause. */
export const SEARCH_QUIET_MS = 500;

interface FoodPickerProps {
  onPick: (food: { id: string; name: string }) => void;
  /** Resets the search when it becomes false, as a closing sheet does. */
  active: boolean;
  /** How a food's row is read aloud: what picking it does. */
  rowLabel: (name: string) => string;
  /**
   * Lists the foods people commonly avoid before anything is typed, less
   * these; left out, nothing is listed until a search.
   */
  suggestedWithout?: ReadonlySet<string>;
}

/**
 * A search for catalog foods (never products), with its results and the reason
 * when it can't answer. The sheets that pick a food to avoid, or one the person
 * doesn't like, share it.
 */
export const FoodPicker: React.FC<FoodPickerProps> = ({
  onPick,
  active,
  rowLabel,
  suggestedWithout,
}) => {
  const { t } = useTranslation('profile');
  const search = useFoodSearch({ active, suggestedWithout });
  const { reset } = search;

  useEffect(() => {
    if (!active) reset();
  }, [active, reset]);

  const notice = search.unavailable
    ? t(
        search.unavailable === 'needsAccount'
          ? 'dietaryProfile.foodSearchNeedsAccount'
          : 'dietaryProfile.foodSearchNeedsConnection',
      )
    : search.failure ??
      (search.noMatches
        ? t('empty.noResultsFor', { query: search.searchTerm })
        : null);

  const rows = (foods: readonly CatalogFood[]) => (
    <RowGroup>
      {foods.map(food => (
        <FoodPickerRow
          key={food.id}
          food={food}
          onPress={onPick}
          accessibilityLabel={rowLabel(food.name)}
        />
      ))}
    </RowGroup>
  );

  return (
    <>
      <SearchBar
        testID={profileTestIDs.foodSearchInput}
        placeholder={t('dietaryProfile.foodSearchPlaceholder')}
        onChangeText={search.onSearchTermChange}
        debounceMs={SEARCH_QUIET_MS}
        autoCapitalize="words"
        returnKeyType="search"
        isLoading={search.searching}
      />
      {search.suggestions.length > 0 ? (
        <View>
          <Text role="label" tone="secondary" style={styles.listTitle}>
            {t('dietaryProfile.avoidSuggestionsTitle')}
          </Text>
          {rows(search.suggestions)}
        </View>
      ) : null}
      {search.foods.length > 0 ? rows(search.foods) : null}
      {notice !== null && (
        <Text role="body" tone="secondary" align="center">
          {notice}
        </Text>
      )}
    </>
  );
};

const styles = StyleSheet.create(theme => ({
  listTitle: {
    marginBottom: theme.spacing.md,
  },
}));
