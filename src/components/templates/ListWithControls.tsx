import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

/**
 * A list with controls that stay put above it: its search, filters and
 * list-wide actions. They stack in the page gutter, and the rows stop a stack
 * gap below them at rest and while scrolling, never flush against them. The
 * gap is the controls', so the list takes no lead-in of its own:
 * `useScreenListInset({ belowControls: true })`
 * (`listUnderControlsTakesNoLeadIn.test.ts`). `children` is the list, or what
 * shows in its place.
 */
export const ListWithControls: React.FC<{
  controls: React.ReactNode;
  children: React.ReactNode;
}> = ({ controls, children }) => (
  <View style={styles.pane}>
    <View style={styles.controls}>{controls}</View>
    {children}
  </View>
);

const styles = StyleSheet.create(theme => ({
  pane: {
    flex: 1,
  },
  // The clearance is the controls', so it does not scroll away with the rows.
  controls: {
    paddingHorizontal: theme.layout.pageGutter,
    paddingBottom: theme.layout.stackGap,
    gap: theme.layout.stackGap,
  },
}));
