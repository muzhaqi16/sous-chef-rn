import React from 'react';
import { ScrollView, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { ItemCardSkeleton } from '#components/molecules/ItemCardSkeleton';
import { commonStyles } from '#styles/commonStyles';

const ITEM_COUNT = 10;

/**
 * Skeleton for the RecipeMain item list only.
 *
 * The SearchBar is rendered as a real component in the DeferredScreen fallback,
 * so this skeleton only covers the item rows, below the list's header blocks.
 */
export const RecipeSkeleton: React.FC<{ header?: React.ReactNode }> = ({
  header,
}) => (
  <ScrollView
    contentContainerStyle={[commonStyles.pageColumn, styles.container]}
    showsVerticalScrollIndicator={false}
  >
    {header}
    <View>
      {Array.from({ length: ITEM_COUNT }, (_, index) => (
        <ItemCardSkeleton key={index} />
      ))}
    </View>
  </ScrollView>
);

const styles = StyleSheet.create(theme => ({
  // A sibling of the real list, so it owns the gutter the list pads inside
  // its content: a gutter outside the ScrollView clips the row shadows square.
  // A header block that renders nothing takes no gap. No lead-in: it sits
  // under `ListWithControls`, whose controls hold the gap.
  container: {
    paddingHorizontal: theme.layout.pageGutter,
    paddingBottom: theme.spacing.md,
    gap: theme.layout.rowGap,
  },
}));
