import { act, renderHook } from '@testing-library/react-native';
import {
  StyleSheet,
  UnistyleDependency,
  UnistylesRuntime,
} from 'react-native-unistyles';
import { useThemePreferences } from '#store/displaySettings';
import { ThemePreference } from '#store/slices/preferenceTypes';
import { darkTheme, lightTheme } from '#theme/themes';
import { useCurrentTheme } from '../useCurrentTheme';

const getTheme = jest.mocked(UnistylesRuntime.getTheme);
const addChangeListener = jest.mocked(StyleSheet.addChangeListener);

beforeEach(() => {
  getTheme.mockReturnValue(lightTheme);
});

describe('useCurrentTheme', () => {
  it('has the new theme as soon as a display setting is written', () => {
    const settings = renderHook(() => useThemePreferences());
    const { result } = renderHook(() => useCurrentTheme());
    expect(result.current.theme).toBe(lightTheme);

    // Unistyles, mocked, never reports the change.
    getTheme.mockReturnValue(darkTheme);
    act(() => settings.result.current.setTheme(ThemePreference.DARK));

    expect(result.current.theme).toBe(darkTheme);
  });

  it("follows a change of the phone's own, until it unmounts", () => {
    const listening = new Set<Parameters<typeof addChangeListener>[0]>();
    addChangeListener.mockImplementation(listener => {
      listening.add(listener);
      return () => listening.delete(listener);
    });
    const { result, unmount } = renderHook(() => useCurrentTheme());

    getTheme.mockReturnValue(darkTheme);
    act(() =>
      listening.forEach(listener => listener([UnistyleDependency.Theme])),
    );
    expect(result.current.theme).toBe(darkTheme);

    unmount();
    expect(listening.size).toBe(0);
  });
});
