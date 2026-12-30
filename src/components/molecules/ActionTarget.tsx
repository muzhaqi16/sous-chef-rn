import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { AppPressable } from '#components/atoms/AppPressable';
import { BarPressable } from '#components/atoms/BarPressable';
import { ActionMenu, type MenuItem } from '#components/molecules/ActionMenu';
import { toastService } from '#services/toastService';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';

interface ActionTargetProps {
  onPress?: () => void;
  /** Opens these choices in the platform's menu in place of `onPress`. */
  menu?: readonly MenuItem[];
  disabled: boolean;
  /** Why it can't run, which a tap says. */
  disabledReason?: string;
  /** It sits in a bar, whose button takes no colour of its own. */
  inBar?: boolean;
  style: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  testID?: string;
  children: React.ReactNode;
}

/** An action's touch target: a tap runs the action or opens its menu. */
export const ActionTarget: React.FC<ActionTargetProps> = ({
  onPress,
  menu,
  disabled,
  disabledReason,
  inBar = false,
  style,
  accessibilityLabel,
  testID,
  children,
}) => {
  const Target = inBar ? BarPressable : AppPressable;
  return menu && !disabled && !disabledReason ? (
    <ActionMenu
      items={menu}
      accessibilityLabel={accessibilityLabel}
      style={style}
      testID={testID}
    >
      {children}
    </ActionMenu>
  ) : (
    <Target
      style={style}
      onPress={
        disabledReason ? () => toastService.info(disabledReason) : onPress
      }
      // Pressable writes any non-null `disabled` over the state's own.
      disabled={disabled || undefined}
      testID={testID}
      accessibilityLabel={
        disabledReason
          ? accessibilityLabelOf(accessibilityLabel, disabledReason)
          : accessibilityLabel
      }
      accessibilityState={{ disabled: disabled || !!disabledReason }}
    >
      {children}
    </Target>
  );
};
