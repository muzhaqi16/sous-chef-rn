import React from 'react';
import { ScrollView } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { ShoppingListItemSkeleton } from '#features/shoppingList/components/skeletons/ShoppingListItemSkeleton';
import { commonStyles } from '#styles/commonStyles';

const ITEM_COUNT = 10;

/**
 * Skeleton for the ShoppingList item list only.
 *
 * The SearchBar and FilterTabBar are sticky elements rendered outside the
 * scrollable list, so the skeleton only covers the item rows.
 */
export const ShoppingListSkeleton: React.FC = () => (
  <ScrollView
    contentContainerStyle={[commonStyles.pageColumn, styles.container]}
    showsVerticalScrollIndicator={false}
  >
    {Array.from({ length: ITEM_COUNT }, (_, index) => (
      <ShoppingListItemSkeleton key={index} />
    ))}
  </ScrollView>
);

const styles = StyleSheet.create(theme => ({
  // No lead-in: it sits under `ListWithControls`, whose controls hold the gap.
  container: {
    paddingHorizontal: theme.layout.pageGutter,
  },
}));
