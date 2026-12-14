import React from 'react';
import type { ViewStyle } from 'react-native';
import { View } from 'react-native';
import { AppPressable } from '#components/atoms/AppPressable';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';

/** The box's side, as drawn. */
const BOX = 24;

interface FormCheckboxProps {
  label: string;
  checked: boolean;
  onPress: () => void;
  error?: string;
  disabled?: boolean;
  containerStyle?: ViewStyle;
}

export const FormCheckbox: React.FC<FormCheckboxProps> = ({
  label,
  checked,
  onPress,
  error,
  disabled = false,
  containerStyle,
}) => {
  return (
    <View style={containerStyle}>
      <AppPressable
        style={styles.checkboxRow}
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="checkbox"
        accessibilityState={{ checked, disabled }}
      >
        <View
          style={[
            styles.checkbox,
            checked && styles.checkboxChecked,
            disabled && styles.disabledCheckbox,
          ]}
        >
          {!!checked && (
            <Icon name="checkmark" size="xsPlus" tone="onPrimary" />
          )}
        </View>
        <Text style={[styles.label, disabled && styles.disabledLabel]}>
          {label}
        </Text>
      </AppPressable>
      {error ? (
        <Text role="error" tone="error" style={styles.errorText}>
          {error}
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  // The touch target reaches the platform floor above and below the box, and
  // is pulled by the same slack, so only the row as drawn takes room.
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: (theme.sizes.touchTarget.min - BOX) / 2,
    marginVertical: -(theme.sizes.touchTarget.min - BOX) / 2,
  },
  checkbox: {
    width: BOX,
    height: BOX,
    borderRadius: theme.radii.xs,
    borderCurve: 'continuous',
    borderWidth: theme.borderWidth.medium,
    borderColor: theme.colors.controlBorder,
    backgroundColor: 'transparent',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: theme.spacing.base,
  },
  checkboxChecked: {
    borderColor: theme.colors.primary,
    backgroundColor: theme.colors.primary,
  },
  disabledCheckbox: {
    opacity: theme.opacity.disabled,
  },
  label: {
    flex: 1,
  },
  disabledLabel: {
    opacity: theme.opacity.disabled,
  },
  errorText: {
    marginTop: theme.spacing.xs,
  },
}));
