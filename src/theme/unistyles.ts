import { StyleSheet, UnistylesRuntime } from 'react-native-unistyles';
import { lightTheme, darkTheme } from './themes';
import { breakpoints } from './foundations/breakpoints';

// Each theme is checked against the other's type, so a token one of them lacks
// fails to compile rather than reading undefined in that appearance.
const appThemes: { light: typeof lightTheme; dark: typeof lightTheme } = {
  light: lightTheme satisfies typeof darkTheme,
  dark: darkTheme,
};

type AppBreakpoints = typeof breakpoints;
type AppThemes = typeof appThemes;

declare module 'react-native-unistyles' {
  export interface UnistylesThemes extends AppThemes {}
  export interface UnistylesBreakpoints extends AppBreakpoints {}
}

StyleSheet.configure({
  settings: {
    // Runs synchronously at config time — UnistylesRuntime.colorScheme is
    // available from the native layer before any component renders. After
    // rehydration the stored preference drives it (`applyThemeToRuntime`).
    initialTheme: () => {
      // The library does not export its ColorScheme enum; compare the string it holds.
      const scheme: string = UnistylesRuntime.colorScheme;
      return scheme === 'dark' ? 'dark' : 'light';
    },
  },
  breakpoints,
  themes: appThemes,
});
