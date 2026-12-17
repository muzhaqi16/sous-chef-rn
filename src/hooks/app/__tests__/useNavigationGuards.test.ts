import { act, renderHook } from '@testing-library/react-native';
import { useStore } from '#store';
import type { NavigationState } from '#store/slices/appSlice';
import {
  useIsAuth,
  useIsVerification,
  useIsOnboarding,
  useIsMainApp,
} from '../useNavigationGuards';

/** The app at `state`: signed out for `auth`, else a signed-in person's. */
const at = (state: NavigationState) => {
  act(() => {
    if (state !== 'auth') {
      useStore.getState().setAuth(
        {
          id: 'u1',
          email: 'cook@example.com',
          isEmailVerified: true,
          isOnboarded: true,
        },
        'access',
        'refresh',
      );
    }
    useStore.getState().setNavigationState(state);
  });
};

describe('useIsAuth', () => {
  it('returns true when navigationState is auth', () => {
    at('auth');
    const { result } = renderHook(() => useIsAuth());
    expect(result.current).toBe(true);
  });

  it('returns false when navigationState is not auth', () => {
    at('main_app');
    const { result } = renderHook(() => useIsAuth());
    expect(result.current).toBe(false);
  });
});

describe('useIsVerification', () => {
  it('returns true when navigationState is verification', () => {
    at('verification');
    const { result } = renderHook(() => useIsVerification());
    expect(result.current).toBe(true);
  });

  it('returns false when navigationState is not verification', () => {
    at('auth');
    const { result } = renderHook(() => useIsVerification());
    expect(result.current).toBe(false);
  });
});

describe('useIsOnboarding', () => {
  it('returns true when navigationState is onboarding', () => {
    at('onboarding');
    const { result } = renderHook(() => useIsOnboarding());
    expect(result.current).toBe(true);
  });

  it('returns false when navigationState is not onboarding', () => {
    at('main_app');
    const { result } = renderHook(() => useIsOnboarding());
    expect(result.current).toBe(false);
  });
});

describe('useIsMainApp', () => {
  it('returns true when navigationState is main_app', () => {
    at('main_app');
    const { result } = renderHook(() => useIsMainApp());
    expect(result.current).toBe(true);
  });

  it('returns false when navigationState is not main_app', () => {
    at('auth');
    const { result } = renderHook(() => useIsMainApp());
    expect(result.current).toBe(false);
  });
});
