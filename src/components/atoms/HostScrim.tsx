import React from 'react';
import type { BottomSheetBackdropProps } from '@gorhom/bottom-sheet';
import Animated, {
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';
import { StyleSheet } from 'react-native-unistyles';
import { Pressable } from '#components/atoms/themedComponents';
import { kitTestIDs } from '#components/testIDs';

/**
 * gorhom's `backdropComponent` for a sheet pushed over another: the global dim
 * sits behind every sheet, and this renders in the pushed sheet's own portal,
 * over the sheet beneath. Clear unless `overHost` (set as the sheet claims the
 * backdrop); clear, it takes the taps the global dim would, with the same press.
 */
export function createHostScrim(
  opacity: SharedValue<number>,
  overHost: SharedValue<boolean>,
  onPress: () => void,
) {
  return function HostScrim({ style }: BottomSheetBackdropProps) {
    const animatedStyle = useAnimatedStyle(() => ({
      opacity: overHost.get() ? opacity.get() : 0,
    }));
    return (
      <Animated.View style={[style, animatedStyle]}>
        <Pressable
          style={styles.scrim}
          onPress={onPress}
          accessible={false}
          testID={kitTestIDs.hostScrim}
        />
      </Animated.View>
    );
  };
}

const styles = StyleSheet.create(theme => ({
  scrim: {
    flex: 1,
    backgroundColor: theme.colors.black,
  },
}));
