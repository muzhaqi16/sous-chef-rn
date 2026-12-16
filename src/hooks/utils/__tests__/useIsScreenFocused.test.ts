import { act } from '@testing-library/react-native';
import {
  renderHookOnDevice,
  standIn,
} from '#/test-utils/builders/renderOnDevice';
import { navigationRef } from '#services/NavigationService';
import { useIsScreenFocused } from '../useIsScreenFocused';

/** Told what the hook returned, render by render. */
const rendered = jest.fn();

beforeEach(() => rendered.mockClear());

describe('useIsScreenFocused', () => {
  it('starts focused', () => {
    renderHookOnDevice(() => rendered(useIsScreenFocused()));

    // The stack's focus lands in an effect within the render's `act`, so only
    // the first render shows what the hook starts from.
    expect(rendered).toHaveBeenNthCalledWith(1, true);
  });

  it('follows the screen through a blur and back', () => {
    const { result } = renderHookOnDevice(() => useIsScreenFocused(), {
      screens: { Profile: standIn },
    });

    act(() => navigationRef.navigate('Profile'));
    expect(result.current).toBe(false);

    act(() => navigationRef.goBack());
    expect(result.current).toBe(true);
  });
});
