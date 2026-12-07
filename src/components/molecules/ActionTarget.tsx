import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { AppPressable } from '#components/atoms/AppPressable';
import { ActionMenu, type MenuItem } from '#components/molecules/ActionMenu';

interface ActionTargetProps {
  onPress?: () => void;
  /** Opens these choices in the platform's menu in place of `onPress`. */
  menu?: readonly MenuItem[];
  disabled: boolean;
  style: StyleProp<ViewStyle>;
  hitSlop?: number;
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
  hitSlop,
  accessibilityLabel,
  testID,
  children,
}) =>
  menu && !disabled ? (
    <ActionMenu items={menu} hitSlop={hitSlop}>
      <View
        style={style}
        accessible
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        testID={testID}
      >
        {children}
      </View>
    </ActionMenu>
  ) : (
    <AppPressable
      style={style}
      onPress={onPress}
      disabled={disabled}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={hitSlop}
    >
      {children}
    </AppPressable>
  );
