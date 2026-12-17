import React from 'react';
import { act, render } from '@testing-library/react-native';
import { WindowBackground } from '#native/WindowBackground';
import { useDisplayStore } from '#store/displayStore';
import { ThemePreference } from '#store/slices/preferenceTypes';
import { ThemedStatusBar } from '../ThemedStatusBar';

jest.mock('#native/WindowBackground', () => ({
  WindowBackground: { setTheme: jest.fn() },
}));

const setWindowTheme = jest.mocked(WindowBackground.setTheme);
const choose = (theme: ThemePreference) =>
  act(() => {
    useDisplayStore.getState().setTheme(theme);
  });

beforeEach(() => {
  setWindowTheme.mockClear();
});

describe('ThemedStatusBar', () => {
  it('lets the window follow the system on the system preference', () => {
    choose(ThemePreference.SYSTEM);

    render(<ThemedStatusBar />);

    expect(setWindowTheme).toHaveBeenLastCalledWith('light', true);
  });

  it('pins the window to a chosen theme', () => {
    choose(ThemePreference.DARK);

    render(<ThemedStatusBar />);

    expect(setWindowTheme).toHaveBeenLastCalledWith('dark', false);
  });

  it('unpins the window even when the system resolves to the same theme', () => {
    choose(ThemePreference.LIGHT);
    render(<ThemedStatusBar />);
    expect(setWindowTheme).toHaveBeenLastCalledWith('light', false);

    choose(ThemePreference.SYSTEM);

    expect(setWindowTheme).toHaveBeenLastCalledWith('light', true);
  });
});
