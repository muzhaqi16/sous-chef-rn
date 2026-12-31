import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { AppPressable } from '#components/atoms/AppPressable';
import { ExpandChevron } from '#components/atoms/ExpandChevron';
import { Icon, type IconName } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';

interface SelectorSectionHeaderProps {
  icon: IconName;
  title: string;
  /** Makes the heading a press that shows and hides its group. */
  toggle?: { expanded: boolean; onPress: () => void; testID?: string };
}

/** A group's heading in the list selector. */
export const SelectorSectionHeader: React.FC<SelectorSectionHeaderProps> = ({
  icon,
  title,
  toggle,
}) => {
  const heading = (
    <>
      <Icon name={icon} size="2xsPlus" tone="textTertiary" />
      <Text role="label" tone="tertiary" style={styles.sectionHeaderText}>
        {title}
      </Text>
    </>
  );
  if (!toggle) return <View style={styles.sectionHeader}>{heading}</View>;
  return (
    <AppPressable
      style={[styles.sectionHeader, styles.toggle]}
      onPress={toggle.onPress}
      accessibilityRole="button"
      accessibilityState={{ expanded: toggle.expanded }}
      testID={toggle.testID}
    >
      {heading}
      <ExpandChevron expanded={toggle.expanded} tone="textTertiary" />
    </AppPressable>
  );
};

const styles = StyleSheet.create(theme => ({
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    paddingVertical: theme.spacing.xs,
    paddingHorizontal: theme.spacing.xs,
  },
  toggle: {
    minHeight: theme.sizes.touchTarget.min,
  },
  sectionHeaderText: {
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
}));
