import { renderHook } from '@testing-library/react-native';
import { requirePlatform } from '#platform/install';
import { memoryAppearance } from '#/test-utils/memoryPlatform';
import { DISPLAY_DEFAULTS, useDisplayStore } from '#store/displayStore';
import { usePhoneContrastSync } from '../usePhoneContrastSync';

/** Whether the contrast last applied is high. */
const shownHigh = (apply: jest.SpyInstance) =>
  (apply.mock.lastCall as [{ highContrast: boolean }] | undefined)?.[0]
    .highContrast;

let apply: jest.SpyInstance;

beforeEach(() => {
  memoryAppearance().reportHighContrast(false);
  useDisplayStore.setState({
    ...DISPLAY_DEFAULTS,
    phoneAsksHighContrast: false,
  });
  apply = jest.spyOn(requirePlatform('appearance'), 'apply');
});

afterEach(() => {
  apply.mockRestore();
});

it('shows high contrast while the phone asks for it', () => {
  renderHook(() => usePhoneContrastSync());

  memoryAppearance().reportHighContrast(true);
  expect(shownHigh(apply)).toBe(true);

  memoryAppearance().reportHighContrast(false);
  expect(shownHigh(apply)).toBe(false);
});

it('shows what the phone asked for before the app started', () => {
  memoryAppearance().reportHighContrast(true);

  renderHook(() => usePhoneContrastSync());

  expect(shownHigh(apply)).toBe(true);
});

it('stops following the phone once unmounted', () => {
  const { unmount } = renderHook(() => usePhoneContrastSync());
  unmount();

  memoryAppearance().reportHighContrast(true);

  expect(apply).not.toHaveBeenCalled();
});
