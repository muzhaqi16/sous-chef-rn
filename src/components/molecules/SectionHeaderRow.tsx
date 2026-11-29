import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { TextLink } from '#components/atoms/TextLink';

export interface SectionHeaderAction {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
}

interface SectionHeaderRowProps {
  title: string;
  /** A text action at the row's end, such as "See all" or "Add all". */
  action?: SectionHeaderAction;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** A section's heading with an optional action for the whole section. */
export const SectionHeaderRow: React.FC<SectionHeaderRowProps> = ({
  title,
  action,
  style,
  testID,
}) => (
  <View style={[styles.row, style]} testID={testID}>
    <SectionHeader style={styles.title}>{title}</SectionHeader>
    {action ? (
      <TextLink
        label={action.label}
        onPress={action.onPress}
        disabled={action.disabled}
        testID={action.testID}
      />
    ) : null}
  </View>
);

const styles = StyleSheet.create(theme => ({
  // Wraps rather than pushing the action past the screen edge at large text.
  title: {
    flexShrink: 1,
  },
  // As tall as its heading with or without an action, which sits 8 above the
  // section's content.
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.md,
    paddingBottom: theme.spacing.sm,
  },
}));
