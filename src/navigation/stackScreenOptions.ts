import { Platform } from 'react-native';
import type { Theme } from '@react-navigation/native';
import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';

/**
 * What every native stack's screens share. The bar stays hidden until a
 * screen's scaffold draws a standard header into it (`NativeHeader`), so a
 * camera, a nested stack or a headerless step shows none. The title keeps the
 * platform's type, which the system font matches. On iOS the top screen owns
 * the status bar (react-native-screens forwards it past `StatusBar`).
 */
export const stackScreenOptions = (
  theme: Theme,
): NativeStackNavigationOptions => ({
  ...(Platform.OS === 'ios' && {
    statusBarStyle: theme.dark ? 'light' : 'dark',
  }),
  headerShown: false,
  contentStyle: { backgroundColor: theme.colors.background },
  headerStyle: { backgroundColor: theme.colors.background },
  headerTintColor: theme.colors.text,
  headerTitleStyle: { color: theme.colors.text },
  headerTitleAlign: 'center',
  headerBackButtonDisplayMode: 'minimal',
  headerShadowVisible: false,
});
