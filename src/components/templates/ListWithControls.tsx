import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { commonStyles } from '#styles/commonStyles';

/**
 * A list's fixed controls (search, filters, list-wide actions) above it, outside
 * it, so the refresh spinner drops from the list's top. The gap to the rows is
 * the controls', so the list takes no lead-in (`useScreenListInset`'s
 * `belowControls`). `children` is the list, or what shows in its place.
 */
export const ListWithControls: React.FC<{
  controls: React.ReactNode;
  children: React.ReactNode;
}> = ({ controls, children }) => (
  <View style={styles.pane}>
    <View style={[commonStyles.pageColumn, styles.controls]}>{controls}</View>
    {children}
  </View>
);

const styles = StyleSheet.create(theme => ({
  pane: {
    flex: 1,
  },
  controls: {
    paddingHorizontal: theme.layout.pageGutter,
    paddingBottom: theme.layout.stackGap,
    gap: theme.layout.stackGap,
  },
}));
