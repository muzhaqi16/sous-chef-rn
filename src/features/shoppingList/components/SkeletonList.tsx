import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { ScrollView } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { commonStyles } from '#styles/commonStyles';

interface SkeletonListProps {
  count?: number;
  SkeletonComponent: React.ComponentType;
  containerStyle?: StyleProp<ViewStyle>;
}

/** Scrollable list of skeleton placeholders; pairs with `useDeferredRender()`. */
export const SkeletonList: React.FC<SkeletonListProps> = ({
  count = 6,
  SkeletonComponent,
  containerStyle,
}) => (
  <ScrollView
    style={styles.fill}
    contentContainerStyle={[
      commonStyles.pageColumn,
      styles.container,
      containerStyle,
    ]}
    showsVerticalScrollIndicator={false}
  >
    {Array.from({ length: count }, (_, index) => (
      <SkeletonComponent key={index} />
    ))}
  </ScrollView>
);

const styles = StyleSheet.create(theme => ({
  fill: {
    flex: 1,
  },
  container: {
    // This IS the list rendering the skeleton row, and a `RowCard` carries no
    // horizontal inset by design, so the gutter has to come from here.
    paddingHorizontal: theme.layout.pageGutter,
    // No lead-in, as the real list it stands beside: the controls above hold
    // the gap, so the rows do not jump on release.
    paddingBottom: theme.spacing.sm,
    flexGrow: 1,
  },
}));
