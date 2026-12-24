import { useEffect, useLayoutEffect, useRef } from 'react';
import { StatusBar } from 'react-native';
import { UnistylesRuntime, useUnistyles } from 'react-native-unistyles';
import { useTheme } from '#store/displaySettings';
import { useIsHydrated } from '#store/useAppStore';
import { Telemetry } from '#services/telemetry';
import { WindowBackground } from '#native/WindowBackground';
import { ThemePreference } from '#store/slices/preferenceTypes';

export const ThemedStatusBar = () => {
  const { rt } = useUnistyles();
  const isHydrated = useIsHydrated();
  const userThemePreference = useTheme();

  // Resolved from the stored preference and the system scheme — the inputs
  // `applyThemeToRuntime` resolves — rather than read back from
  // `rt.themeName`.
  const resolvedTheme: 'light' | 'dark' =
    userThemePreference === ThemePreference.DARK
      ? 'dark'
      : userThemePreference === ThemePreference.LIGHT
      ? 'light'
      : rt.colorScheme === 'dark'
      ? 'dark'
      : 'light';

  const followsSystem = userThemePreference === ThemePreference.SYSTEM;

  const barStyle = resolvedTheme === 'dark' ? 'light-content' : 'dark-content';

  // Read from the *registered* Unistyles theme so any runtime overrides
  // the display settings applied (e.g. high-contrast text or a future
  // background tweak) flow through. Static module imports would snapshot
  // the original `themes.ts` exports and skip live overrides.
  const bgColor = UnistylesRuntime.getTheme(resolvedTheme).colors.background;

  // Sync native theme: root view background, iOS system UI style, and the
  // Android navigation bar's button colour.
  // Skip before hydration to preserve AppDelegate's setup.
  useLayoutEffect(() => {
    if (!isHydrated) return;

    UnistylesRuntime.setRootViewBackgroundColor(bgColor);
    WindowBackground.setTheme(resolvedTheme, followsSystem);
  }, [isHydrated, resolvedTheme, followsSystem, bgColor]);

  // Track theme changes for telemetry
  const prevThemeRef = useRef(rt.themeName);
  useEffect(() => {
    if (isHydrated && prevThemeRef.current !== rt.themeName) {
      Telemetry.trackEvent('theme_changed', {
        from: prevThemeRef.current,
        to: rt.themeName,
      });
      prevThemeRef.current = rt.themeName;
    }
  }, [rt.themeName, isHydrated]);

  // Before hydration, render nothing — AppDelegate's native setup persists.
  if (!isHydrated) return null;

  return (
    <StatusBar
      barStyle={barStyle}
      hidden={false}
      animated
      showHideTransition="fade"
    />
  );
};
