import React from 'react';
import type { AccessibilityRole, ViewStyle } from 'react-native';
import { View } from 'react-native';
import { Pressable as GesturePressable } from 'react-native-gesture-handler';
import { StyleSheet } from 'react-native-unistyles';
import { BaseSwitch } from '#components/atoms/BaseSwitch';
import { Pressable } from '#components/atoms/themedComponents';
import { Text } from '#components/atoms/Text';
import { kitTestIDs } from '#components/testIDs';
import { useInBottomSheet } from '#hooks/ui/useInBottomSheet';
import { HapticService } from '#services/haptic/HapticService';
import { useInSettingsCard } from './settingsCard';

interface SettingSwitchProps {
  title: string;
  description?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  loading?: boolean;
  isAction?: boolean;
  /** On the row, which carries the switch's role and checked state. */
  testID?: string;
  containerStyle?: ViewStyle;
  /** The rule under the row; off for the last row in a card. */
  showBorder?: boolean;
}

const SWITCH_ROLE: AccessibilityRole = 'switch';

/**
 * A switch setting by props. Deliberately NOT routed through `SettingRow`:
 * that component renders a `TextEditBottomSheet` unconditionally, so every
 * switch would mount a sheet it never opens.
 *
 * The whole row is the switch: a press anywhere toggles it, and a screen
 * reader meets one element. The drawn switch takes no touch of its own.
 */
export const SettingSwitch: React.FC<SettingSwitchProps> = ({
  title,
  description,
  value,
  onValueChange,
  disabled = false,
  loading = false,
  testID,
  containerStyle,
  showBorder = true,
}) => {
  // In a sheet, RNGH's: on Android gorhom's gestures can win a touch from
  // RN's Pressable. Themed styles sit on the inner View either way.
  const inSheet = useInBottomSheet();
  const inCard = useInSettingsCard();
  const inert = disabled || loading;
  const rowProps = {
    onPress: () => {
      HapticService.selection();
      onValueChange(!value);
    },
    disabled: inert,
    accessibilityRole: SWITCH_ROLE,
    // The row's label replaces the text inside it, so the description joins
    // it: a screen reader user can turn hints off.
    accessibilityLabel: description ? `${title}, ${description}` : title,
    accessibilityState: { checked: value, disabled: inert, busy: loading },
    testID,
  };
  const row = ({ pressed }: { pressed: boolean }) => (
    <View
      testID={kitTestIDs.settingSwitchSurface}
      style={[
        styles.container,
        inCard && styles.containerInCard,
        !showBorder && styles.containerBorderless,
        disabled && styles.containerDisabled,
        pressed && styles.pressed,
        containerStyle,
      ]}
    >
      <View style={styles.textContainer}>
        <Text style={[styles.title, disabled && styles.titleDisabled]}>
          {title}
        </Text>
        {!!description && (
          <Text
            role="caption"
            style={[styles.description, disabled && styles.descriptionDisabled]}
          >
            {description}
          </Text>
        )}
      </View>
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <BaseSwitch
          value={value}
          onValueChange={onValueChange}
          disabled={disabled}
          loading={loading}
        />
      </View>
    </View>
  );
  return inSheet ? (
    <GesturePressable {...rowProps}>{row}</GesturePressable>
  ) : (
    <Pressable {...rowProps}>{row}</Pressable>
  );
};

const styles = StyleSheet.create(theme => ({
  container: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: theme.spacing.md,
    backgroundColor: theme.colors.surface,
    borderBottomWidth: theme.borderWidth.hairline,
    borderBottomColor: theme.colors.border,
  },
  containerInCard: {
    backgroundColor: theme.colors.surfaceVariant,
  },
  containerBorderless: {
    borderBottomWidth: theme.borderWidth.none,
  },
  containerDisabled: {
    opacity: theme.opacity.disabled,
  },
  pressed: {
    opacity: theme.opacity.pressed,
  },
  textContainer: {
    flex: 1,
    marginRight: theme.spacing.md,
  },
  title: {
    color: theme.colors.textPrimary,
    marginBottom: theme.spacing.xs,
  },
  titleDisabled: {
    color: theme.colors.textTertiary,
  },
  description: {
    color: theme.colors.textSecondary,
  },
  descriptionDisabled: {
    color: theme.colors.textTertiary,
  },
}));
