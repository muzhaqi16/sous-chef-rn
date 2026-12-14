import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { AppPressable } from '#components/atoms/AppPressable';
import { ActionMenu, type MenuItem } from '#components/molecules/ActionMenu';

interface ActionTargetProps {
  onPress?: () => void;
  /** Opens these choices in the platform's menu in place of `onPress`. */
  menu?: readonly MenuItem[];
  disabled: boolean;
  style: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  testID?: string;
  children: React.ReactNode;
}

/** A bar action's touch target: a tap runs the action or opens its menu. */
export const ActionTarget: React.FC<ActionTargetProps> = ({
  onPress,
  menu,
  disabled,
  style,
  accessibilityLabel,
  testID,
  children,
}) =>
  menu && !disabled ? (
    <ActionMenu
      items={menu}
      accessibilityLabel={accessibilityLabel}
      style={style}
      testID={testID}
    >
      {children}
    </ActionMenu>
  ) : (
    <AppPressable
      style={style}
      onPress={onPress}
      disabled={disabled}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      {children}
    </AppPressable>
  );
