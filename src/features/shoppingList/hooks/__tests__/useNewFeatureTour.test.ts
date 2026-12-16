import { act } from '@testing-library/react-native';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { useStore } from '#store';
import { useNewFeatureTour } from '../useNewFeatureTour';

const RELEASED = '2026-10-20T00:00:00Z';

const signIn = (createdAt?: string) =>
  act(() => {
    useStore.setState({
      user: {
        id: 'u1',
        email: 'someone@example.com',
        isEmailVerified: true,
        isOnboarded: true,
        ...(createdAt ? { createdAt } : {}),
      },
    });
  });

/** Whether the tour may show, in a build with store mode on unless `on` says not. */
const allowed = (on = true) =>
  renderHookOnDevice(
    () => useNewFeatureTour({ introducedOn: RELEASED, flag: 'storeMode' }),
    { buildFlags: { storeMode: on } },
  ).result.current;

describe('useNewFeatureTour', () => {
  it('An existing user updates: the feature’s tour may show', () => {
    signIn('2026-09-01T12:00:00Z');
    expect(allowed()).toBe(true);
  });

  it('An account kept from before its creation was recorded counts as existing', () => {
    signIn();
    expect(allowed()).toBe(true);
  });

  it('A new account after the release: the tour does not show', () => {
    signIn('2026-11-01T12:00:00Z');
    expect(allowed()).toBe(false);
  });

  it('The feature is switched off: its tour never shows', () => {
    signIn('2026-09-01T12:00:00Z');
    expect(allowed(false)).toBe(false);
  });
});
