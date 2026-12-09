import type { Theme } from '@react-navigation/native';
import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';

/**
 * The platform header's look on a route that shows it: the page's background
 * under the bar, the theme's text for title and back, and no separator, which
 * iOS draws only while a screen's scroll view is off its top edge. The title
 * keeps the platform's type, which the app's system font already matches.
 */
export const nativeHeaderOptions = (
  theme: Theme,
): NativeStackNavigationOptions => ({
  headerStyle: { backgroundColor: theme.colors.background },
  headerTintColor: theme.colors.text,
  headerTitleStyle: { color: theme.colors.text },
  headerTitleAlign: 'center',
  headerBackButtonDisplayMode: 'minimal',
  headerShadowVisible: false,
});
