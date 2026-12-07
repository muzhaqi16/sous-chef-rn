import { act, renderHook } from '@testing-library/react-native';
import { UnistylesRuntime } from 'react-native-unistyles';
import { useStore } from '#store';
import { lightTheme } from '#theme/themes';
import { useAppearance } from '../useAppearance';

const runtime = jest.mocked(UnistylesRuntime);

/** The light theme's colours the last apply handed Unistyles. */
const appliedLightColors = () => {
  const [, updater] =
    runtime.updateTheme.mock.calls
      .filter(([name]) => name === 'light')
      .at(-1) ?? [];
  return updater?.(lightTheme).colors;
};

it('applies the appearance the device kept, once the store has loaded it', () => {
  useStore.setState({ isHydrated: false, primaryColorOverride: '#2563EB' });
  runtime.updateTheme.mockClear();
  renderHook(() => useAppearance());
  expect(runtime.updateTheme).not.toHaveBeenCalled();

  act(() => {
    useStore.setState({ isHydrated: true });
  });

  const applied = appliedLightColors();
  expect(applied).toBeDefined();
  expect(applied?.primary).not.toBe(lightTheme.colors.primary);
});
