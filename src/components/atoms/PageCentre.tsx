import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { Keyboard, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { StyleSheet } from 'react-native-unistyles';
import { useInBottomSheet } from '#hooks/ui/useInBottomSheet';
import { commonStyles } from '#styles/commonStyles';

interface PageCentreProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * Fills the space a page's content would have and centres what stands in for
 * it, above the keyboard while one is up; a tap on the page closes it, as it may
 * have nothing to drag. A sheet lifts itself instead.
 */
export const PageCentre: React.FC<PageCentreProps> = ({ children, style }) => {
  const inSheet = useInBottomSheet();
  // `height`, never `padding`: the view keeps its first measure while the
  // keyboard is up, where padding inside a scroller grows what it measures.
  return (
    <KeyboardAvoidingView
      behavior="height"
      automaticOffset
      enabled={!inSheet}
      // A control on the page is asked first, so its own tap is never taken.
      onStartShouldSetResponder={() => Keyboard.isVisible()}
      onResponderRelease={() => Keyboard.dismiss()}
      style={[styles.page, style]}
    >
      <View style={[commonStyles.pageColumn, styles.centre]}>{children}</View>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  page: {
    flex: 1,
  },
  // Auto margins centre only while there is room, so what is taller than the
  // page starts at its top.
  centre: {
    marginVertical: 'auto',
  },
});
