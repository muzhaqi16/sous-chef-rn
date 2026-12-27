import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Icon, type IconName } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';

/** One fact about a trip or a purchase, behind the icon that names its kind. */
export const DetailLine: React.FC<{
  icon: IconName;
  accent?: boolean;
  testID?: string;
  children: string;
}> = ({ icon, accent = false, testID, children }) => (
  <View style={styles.line} testID={testID}>
    <Icon name={icon} size="xs" tone={accent ? 'primary' : 'textSecondary'} />
    <Text
      role="footnote"
      tone={accent ? 'accent' : 'secondary'}
      style={styles.text}
    >
      {children}
    </Text>
  </View>
);

const styles = StyleSheet.create(theme => ({
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xsPlus,
  },
  text: {
    flexShrink: 1,
  },
}));
