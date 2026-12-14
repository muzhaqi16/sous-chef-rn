import { Platform } from 'react-native';
import type { Theme } from '@react-navigation/native';
import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';

/**
 * What every native stack's screens share. The platform's bar stays hidden
 * until a screen's scaffold draws a standard header into it (`NativeHeader`),
 * so a camera, a nested stack or a step with no header shows none. The bar
 * takes the page's background, the theme's text for title and back, and no
 * separator, which iOS draws only while a scroll view is off its top edge. The
 * title keeps the platform's type, which the app's system font already matches.
 * On iOS the top screen owns the status bar (react-native-screens forwards it
 * there, past `StatusBar`), so each screen states the theme's style.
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
