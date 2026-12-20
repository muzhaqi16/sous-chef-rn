import React, { useEffect } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Text } from '#components/atoms/Text';
import { SearchBar } from '#components/molecules/SearchBar';
import { profileTestIDs } from '#features/profile/testIDs';
import { AvoidFoodRow } from './AvoidFoodRow';
import { useAvoidFoodSearch } from './useAvoidFoodSearch';
import { RowGroup } from '#components/atoms/RowGroup';
import { useUsesWithoutAccount } from '#store/useAppStore';

/** The API allows 30 food searches a minute, so the field waits for typing to pause. */
export const SEARCH_QUIET_MS = 500;

interface AvoidFoodSearchProps {
  onPick: (food: { id: string; name: string }) => void;
  /** Resets the search when it becomes false, as a closing sheet does. */
  active?: boolean;
  /** Item ids already avoided, which the suggestions leave out. */
  avoided?: ReadonlySet<string>;
}

const NONE_AVOIDED: ReadonlySet<string> = new Set();

/**
 * A search for catalog foods (never products) to avoid, with its results and
 * the reason when it can't answer; with nothing typed, the foods people
 * commonly avoid. The avoid sheet and onboarding share it.
 */
export const AvoidFoodSearch: React.FC<AvoidFoodSearchProps> = ({
  onPick,
  active = true,
  avoided = NONE_AVOIDED,
}) => {
  const { t } = useTranslation();
  const withoutAccount = useUsesWithoutAccount();
  const search = useAvoidFoodSearch({ active, avoided });
  const { reset } = search;

  useEffect(() => {
    if (!active) reset();
  }, [active, reset]);

  const notice = search.offline
    ? t(
        withoutAccount
          ? 'dietaryProfile.avoidSearchNeedsAccount'
          : 'dietaryProfile.avoidSearchNeedsConnection',
      )
    : search.failure ??
      (search.noMatches
        ? t('empty.noResultsFor', { query: search.searchTerm })
        : null);

  return (
    <>
      <SearchBar
        testID={profileTestIDs.avoidSearchInput}
        placeholder={t('dietaryProfile.avoidSearchPlaceholder')}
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
          <RowGroup>
            {search.suggestions.map(food => (
              <AvoidFoodRow key={food.id} food={food} onPress={onPick} />
            ))}
          </RowGroup>
        </View>
      ) : null}
      {search.foods.length > 0 ? (
        <RowGroup>
          {search.foods.map(food => (
            <AvoidFoodRow key={food.id} food={food} onPress={onPick} />
          ))}
        </RowGroup>
      ) : null}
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
