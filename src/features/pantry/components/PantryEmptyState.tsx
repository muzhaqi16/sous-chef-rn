import { pantryTestIDs } from '#features/pantry/testIDs';
import React from 'react';
import { useTranslation } from '#i18n';
import { useNoMatchCopy } from '#hooks/search/useNoMatchCopy';
import { View } from 'react-native';
import { EmptyState } from '#components/molecules/EmptyState';
import { DataStateView } from '#components/organisms/DataStateView';
import { PantryScreenSkeleton } from '#features/pantry/components/skeletons/PantryScreenSkeleton';
import { EMPTY_STATE_MIN_HEIGHT } from './pantryDisplay/constants';
import type { PantryEmptyStateProps } from './pantryDisplay/types';
import { StyleSheet } from 'react-native-unistyles';

export function PantryEmptyState({
  showSkeletons,
  ...reason
}: PantryEmptyStateProps) {
  if (showSkeletons) return <PantryScreenSkeleton />;

  return (
    <View style={styles.emptyState}>
      <EmptyReason {...reason} />
    </View>
  );
}

function EmptyReason({
  searchQuery,
  itemCount,
  locationFilter,
  tabs,
  onAddItem,
  addDisabledReason,
  noHomeSelected,
  noHomes,
  noPantries,
  pantriesHidden,
  onSelectHome,
  onCreatePantry,
  overallItemCount,
  foodsOutCount,
  matchesElsewhere = 0,
  onShowAll,
  onShowOutOfStock,
  failure,
}: Omit<PantryEmptyStateProps, 'showSkeletons'>) {
  const { t } = useTranslation('pantry');
  const displayQuery =
    searchQuery.length > 30 ? searchQuery.slice(0, 30) + '...' : searchQuery;
  const noMatch = useNoMatchCopy(displayQuery, true);
  const tabName =
    tabs.find(tab => tab.key === locationFilter)?.label ??
    t('pantryScreen.tabEmptyFallbackName');

  if (noHomes) {
    return (
      <EmptyState
        testID={pantryTestIDs.emptyState}
        icon="home-outline"
        title={t('pantryScreen.noHomeTitle')}
        description={t('pantryScreen.noHomeDescription')}
        action={
          onSelectHome
            ? {
                label: t('labels.getStarted'),
                onPress: onSelectHome,
              }
            : undefined
        }
      />
    );
  }

  if (noHomeSelected) {
    return (
      <EmptyState
        testID={pantryTestIDs.emptyState}
        icon="home-outline"
        title={t('errors.noHomeSelected')}
        description={t('pantryScreen.noHomeSelectedDescription')}
        action={
          onSelectHome
            ? {
                label: t('pantryScreen.noHomeSelectedAction'),
                onPress: onSelectHome,
              }
            : undefined
        }
      />
    );
  }

  if (pantriesHidden) {
    return (
      <EmptyState
        testID={pantryTestIDs.emptyState}
        icon="eye-off-outline"
        title={t('pantryScreen.pantriesHiddenTitle')}
        description={t('pantryScreen.pantriesHiddenDescription')}
      />
    );
  }

  if (noPantries) {
    return (
      <EmptyState
        testID={pantryTestIDs.emptyState}
        icon="basket-outline"
        title={t('pantryScreen.noPantriesTitle')}
        description={t('pantryScreen.noPantriesDescription')}
        action={
          onCreatePantry
            ? {
                label: t('pantryScreen.noPantriesAction'),
                onPress: onCreatePantry,
              }
            : undefined
        }
      />
    );
  }

  if (failure) {
    return <DataStateView state={failure.state} onRetry={failure.onRetry} />;
  }

  // Adding what another place holds would enter it twice.
  if (searchQuery && matchesElsewhere > 0 && onShowAll) {
    return (
      <EmptyState
        testID={pantryTestIDs.emptyState}
        icon="search-outline"
        title={t('pantryScreen.searchNoneInTab', {
          query: displayQuery,
          tabName,
        })}
        description={t('pantryScreen.searchFoundElsewhere', {
          count: matchesElsewhere,
        })}
        action={{ label: t('pantryScreen.searchAll'), onPress: onShowAll }}
      />
    );
  }

  if (searchQuery) {
    return (
      <EmptyState
        testID={pantryTestIDs.emptyState}
        icon="search-outline"
        title={noMatch.title}
        description={
          noMatch.description ?? t('pantryScreen.searchNoResultsDescription')
        }
        action={
          onAddItem
            ? {
                label: t('labels.addItem'),
                onPress: onAddItem,
                disabledReason: addDisabledReason,
              }
            : undefined
        }
      />
    );
  }

  if (locationFilter === 'outOfStock') {
    return (
      <EmptyState
        testID={pantryTestIDs.emptyState}
        icon="basket-outline"
        title={t('pantryScreen.nothingOutTitle')}
        description={t('pantryScreen.nothingOutDescription')}
        action={
          onShowAll
            ? { label: t('pantryScreen.showAll'), onPress: onShowAll }
            : undefined
        }
      />
    );
  }

  // Not a new pantry: what it had is kept for the next time it is bought.
  if (overallItemCount === 0 && foodsOutCount > 0) {
    return (
      <EmptyState
        testID={pantryTestIDs.emptyState}
        icon="basket-outline"
        title={t('pantryScreen.allOutTitle')}
        description={t('pantryScreen.allOutDescription', {
          count: foodsOutCount,
        })}
        action={
          onShowOutOfStock
            ? {
                label: t('pantryScreen.showOutOfStock'),
                onPress: onShowOutOfStock,
              }
            : undefined
        }
      />
    );
  }

  if (locationFilter !== 'all' && itemCount === 0 && overallItemCount > 0) {
    return (
      <EmptyState
        testID={pantryTestIDs.emptyState}
        icon="basket-outline"
        title={t('pantryScreen.tabEmptyTitle', { tabName })}
        description={t('pantryScreen.tabEmptyDescription')}
      />
    );
  }

  return (
    <EmptyState
      testID={pantryTestIDs.emptyState}
      icon="basket-outline"
      title={t('empty.noPantryItems')}
      description={t('pantryScreen.emptySubtitle')}
      action={
        onAddItem
          ? {
              label: t('labels.addItems'),
              onPress: onAddItem,
              disabledReason: addDisabledReason,
            }
          : undefined
      }
    />
  );
}

// Every branch is the same height, so the list does not jump as the reason for
// being empty changes.
const styles = StyleSheet.create({
  emptyState: {
    minHeight: EMPTY_STATE_MIN_HEIGHT,
  },
});
