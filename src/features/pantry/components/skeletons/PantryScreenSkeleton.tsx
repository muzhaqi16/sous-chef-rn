import { pantryTestIDs } from '#features/pantry/testIDs';
import React from 'react';
import { View } from 'react-native';
import { PantryItemSkeleton } from '#features/pantry/components/skeletons/PantryItemSkeleton';

const ITEM_COUNT = 10;

// Covers only the rows: it reaches the list through `PantryEmptyState` in
// `ListFooterComponent`, below the header chrome, which stays visible.
export const PantryScreenSkeleton: React.FC = () => (
  <View testID={pantryTestIDs.loading}>
    {Array.from({ length: ITEM_COUNT }, (_, index) => (
      <PantryItemSkeleton key={index} />
    ))}
  </View>
);
