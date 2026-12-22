import React from 'react';
import {
  Platform,
  type AccessibilityActionEvent,
  type AccessibilityActionInfo,
} from 'react-native';
import { Pressable, type PressableProps } from 'react-native-gesture-handler';

export interface GesturePressableProps extends Omit<PressableProps, 'onPress'> {
  onPress?: (() => void) | undefined;
}

const ACTIVATE: AccessibilityActionInfo = { name: 'activate' };

/**
 * RNGH's `Pressable`, for a control inside its gestures or a gorhom sheet.
 * TalkBack's double tap is a click with no touch, which RNGH reports at (0, 0)
 * and drops as outside the control until a finger has pressed it; the
 * `activate` action takes it instead. (react-native-gesture-handler 3.5.1;
 * seen on a device)
 */
export const GesturePressable: React.FC<GesturePressableProps> = ({
  onPress,
  accessibilityLabel,
  accessibilityActions,
  onAccessibilityAction,
  ...rest
}) => {
  const activates =
    Platform.OS === 'android' && !!onPress && rest.disabled !== true;

  const handleAccessibilityAction = (event: AccessibilityActionEvent) => {
    if (activates && event.nativeEvent.actionName === ACTIVATE.name) onPress();
    else onAccessibilityAction?.(event);
  };

  return (
    <Pressable
      {...rest}
      accessibilityLabel={accessibilityLabel}
      onPress={onPress ? () => onPress() : undefined}
      accessibilityActions={
        activates
          ? [ACTIVATE, ...(accessibilityActions ?? [])]
          : accessibilityActions
      }
      onAccessibilityAction={handleAccessibilityAction}
    />
  );
};
