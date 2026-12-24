import { useSyncExternalStore } from 'react';
import {
  StyleSheet,
  UnistyleDependency,
  UnistylesRuntime,
} from 'react-native-unistyles';
import { watchDisplaySettings } from '#store/preferenceAccessors';

// A display setting changes the runtime's theme at once, but Unistyles tells
// React in a later JS task (react-native-unistyles 3.9.1; native, no probe). The
// store tells it in the task that set it; Unistyles, of the phone's own changes.
const subscribe = (listener: () => void) => {
  const stopSettings = watchDisplaySettings(listener);
  const stopRuntime = StyleSheet.addChangeListener(dependencies => {
    if (dependencies.includes(UnistyleDependency.Theme)) listener();
  });
  return () => {
    stopSettings();
    stopRuntime();
  };
};

const currentTheme = () => UnistylesRuntime.getTheme();
const currentThemeName = () => UnistylesRuntime.themeName;

/**
 * The theme as it is now, for a native view coloured through React, so it
 * changes with the page. Re-renders its reader on every theme change.
 */
export const useCurrentTheme = () => ({
  theme: useSyncExternalStore(subscribe, currentTheme),
  themeName: useSyncExternalStore(subscribe, currentThemeName),
});
