import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { AppPressable } from '#components/atoms/AppPressable';
import { Icon, type IconName } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import { useInSettingsCard } from './settingsCard';

interface SettingPressRowProps {
  title: string;
  /** The current choice, named under the title and to a screen reader. */
  value?: string;
  /** What a press does, when the row holds no choice. */
  description?: string;
  /** What a press does: `chevron-forward` opens a choice, a glyph acts in place. */
  trailingIcon: IconName;
  onPress: () => void;
  /** A setting that applies under the row above it. */
  indent?: boolean;
  testID?: string;
}

/**
 * A pressed setting drawn as `SettingSwitch` draws its row, so the rows of a
 * settings card read as one list: a choice behind a chevron, or an action.
 */
export const SettingPressRow: React.FC<SettingPressRowProps> = ({
  title,
  value,
  description,
  trailingIcon,
  onPress,
  indent = false,
  testID,
}) => {
  const inCard = useInSettingsCard();

  return (
    <AppPressable
      haptic
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={description}
      accessibilityValue={value === undefined ? undefined : { text: value }}
      style={[
        styles.container,
        inCard && styles.containerInCard,
        indent && styles.indented,
      ]}
    >
      <View style={styles.text}>
        <Text style={styles.title}>{title}</Text>
        {value === undefined ? null : (
          <Text role="caption" tone="accent">
            {value}
          </Text>
        )}
        {description ? (
          <Text role="caption" tone="secondary">
            {description}
          </Text>
        ) : null}
      </View>
      <Icon name={trailingIcon} size="sm" tone="textSecondary" />
    </AppPressable>
  );
};

const styles = StyleSheet.create(theme => ({
  // `SettingSwitch`'s row: its padding, surfaces and rule.
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    padding: theme.spacing.md,
    backgroundColor: theme.colors.surface,
    borderBottomWidth: theme.borderWidth.hairline,
    borderBottomColor: theme.colors.border,
  },
  containerInCard: {
    backgroundColor: theme.colors.surfaceVariant,
  },
  indented: {
    paddingLeft: theme.spacing.md + theme.spacing.xl,
  },
  text: {
    flex: 1,
  },
  title: {
    color: theme.colors.textPrimary,
    marginBottom: theme.spacing.xs,
  },
}));
