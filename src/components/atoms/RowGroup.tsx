import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

interface RowGroupProps {
  children: React.ReactNode;
  testID?: string;
}

/**
 * Rows stacked outside a FlashList. A `RowCard` carries its list's `rowGap`
 * below itself, because FlashList positions cells and no container gap reaches
 * them; here the last row's gap folds into the stack around the group, so the
 * next block sits the stack's own gap away.
 */
export const RowGroup: React.FC<RowGroupProps> = ({ children, testID }) => (
  <View style={styles.group} testID={testID}>
    {children}
  </View>
);

const styles = StyleSheet.create(theme => ({
  group: {
    marginBottom: -theme.layout.rowGap,
  },
}));
