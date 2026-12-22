import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { AppPressable } from '#components/atoms/AppPressable';
import { Icon, type IconName } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';
import { useInSettingsCard } from './settingsCard';

interface SettingPressRowProps {
  title: string;
  /** The current choice, named under the title and to a screen reader. */
  value?: string;
  /** What a press does, when the row holds no choice. */
  description?: string;
  /** What the row is about, before its title. */
  icon?: IconName;
  /** What a press does: `chevron-forward` opens a choice, a glyph acts in place. */
  trailingIcon?: IconName;
  onPress: () => void;
  /** Removes or deletes; the title and icon take the danger colour. */
  destructive?: boolean;
  /** While what it does is under way. */
  disabled?: boolean;
  /**
   * Why the row can't be pressed, and who can. Shown in the description's
   * place and read with the name.
   */
  disabledReason?: string;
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
  icon,
  trailingIcon,
  onPress,
  destructive = false,
  disabled = false,
  disabledReason,
  indent = false,
  testID,
}) => {
  const inCard = useInSettingsCard();
  const inert = disabled || !!disabledReason;
  // A reason stays at the secondary tone while the title dims: it is what the
  // person needs to read.
  const note = disabledReason ?? description;

  return (
    <AppPressable
      haptic
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      disabled={inert}
      // The note joins the name: a screen reader user can turn hints off.
      accessibilityLabel={accessibilityLabelOf(title, note)}
      accessibilityState={{ disabled: inert }}
      accessibilityValue={value === undefined ? undefined : { text: value }}
      style={[
        styles.container,
        inCard && styles.containerInCard,
        indent && styles.indented,
      ]}
    >
      {icon ? (
        <Icon
          name={icon}
          size="sm"
          tone={inert ? 'iconDisabled' : destructive ? 'danger' : 'primary'}
        />
      ) : null}
      <View style={styles.text}>
        <Text tone={inert ? 'tertiary' : destructive ? 'danger' : 'primary'}>
          {title}
        </Text>
        {value === undefined ? null : (
          <Text role="caption" tone="accent">
            {value}
          </Text>
        )}
        {note ? (
          <Text role="caption" tone="secondary">
            {note}
          </Text>
        ) : null}
      </View>
      {trailingIcon ? (
        <Icon
          name={trailingIcon}
          size="sm"
          tone={inert ? 'iconDisabled' : 'textSecondary'}
        />
      ) : null}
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
    gap: theme.spacing.xs,
  },
}));
