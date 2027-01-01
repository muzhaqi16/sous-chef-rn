import React, { useState } from 'react';
import { Keyboard, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Text } from '#components/atoms/Text';
import { SearchBar } from '#components/molecules/SearchBar';
import type { CatalogFood } from '#features/profile/domain/catalogFood';
import { profileTestIDs } from '#features/profile/testIDs';
import { FoodPickerRow } from './FoodPickerRow';
import { useFoodSearch } from '#features/profile/hooks/useFoodSearch';
import { RowGroup } from '#components/atoms/RowGroup';

/** The API allows 30 food searches a minute, so the field waits for typing to pause. */
export const SEARCH_QUIET_MS = 500;

interface FoodPickerProps {
  /** Takes a food; the search then empties, showing it among those `picked`. */
  onPick: (food: { id: string; name: string }) => void;
  /** How a food's row is read aloud: what picking it does. */
  rowLabel: (name: string) => string;
  /** The foods picked so far, shown while nothing is typed. */
  picked: React.ReactNode;
  /**
   * Lists the foods people commonly avoid before anything is typed, less
   * these; left out, nothing is listed until a search.
   */
  suggestedWithout?: ReadonlySet<string>;
  /** What else the same search finds, above the foods, which then take a heading. */
  alsoFinds?: {
    placeholder: string;
    render: (searchTerm: string) => React.ReactNode;
  };
}

/**
 * A search for catalog foods (never products), with its results and the reason
 * when it can't answer. The sheets that pick a food to avoid, or one the person
 * doesn't like, share it.
 */
export const FoodPicker: React.FC<FoodPickerProps> = ({
  onPick,
  rowLabel,
  picked,
  suggestedWithout,
  alsoFinds,
}) => {
  const { t } = useTranslation('profile');
  const search = useFoodSearch({ suggestedWithout });
  const [term, setTerm] = useState('');

  const handleTerm = (text: string) => {
    setTerm(text);
    search.onSearchTermChange(text);
  };
  const handlePick = (food: { id: string; name: string }) => {
    Keyboard.dismiss();
    handleTerm('');
    onPick(food);
  };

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
          onPress={handlePick}
          accessibilityLabel={rowLabel(food.name)}
        />
      ))}
    </RowGroup>
  );

  return (
    <>
      <SearchBar
        testID={profileTestIDs.foodSearchInput}
        placeholder={
          alsoFinds?.placeholder ?? t('dietaryProfile.foodSearchPlaceholder')
        }
        value={term}
        onChangeText={handleTerm}
        debounceMs={SEARCH_QUIET_MS}
        autoCapitalize="words"
        returnKeyType="search"
        isLoading={search.searching}
      />
      {alsoFinds?.render(search.searchTerm)}
      {alsoFinds ? (
        <Text role="label" tone="secondary">
          {t('dietaryProfile.foodsTitle')}
        </Text>
      ) : null}
      {search.searchTerm === '' ? picked : null}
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
