import { act, renderHook } from '@testing-library/react-native';
import { useStore } from '../index';
import {
  useUser,
  useSelectedHomeId,
  useSelectedPantryId,
  useSelectedShoppingListId,
  useIsHydrated,
  useIsOnline,
  useIsHomeSelectionReady,
  useCanAccessDevTools,
  usePostLoginState,
  usePantryState,
  useShoppingListState,
  useHomeState,
  useNavigationUtils,
  useNavigationState,
  useSetHomeAndPantry,
  useSetIsHomeSelectionReady,
} from '../useAppStore';
import type { User } from '../slices/authSlice';

const user: User = {
  id: 'u1',
  email: 'test@example.com',
  isEmailVerified: true,
  isOnboarded: true,
};

const signIn = (overrides: Partial<User> = {}) =>
  act(() => {
    useStore
      .getState()
      .setAuth({ ...user, ...overrides }, 'access-token-123', 'refresh-token');
  });

const selectHomeAndPantry = () =>
  act(() => {
    useStore.getState().setHomeAndPantry('home-1', 'pantry-1');
    useStore.getState().setSelectedShoppingListId('list-1');
  });

describe('atomic hooks', () => {
  it('useUser returns the signed-in user', () => {
    signIn();
    const { result } = renderHook(() => useUser());
    expect(result.current).toMatchObject(user);
  });

  it('useSelectedHomeId returns the selected home', () => {
    selectHomeAndPantry();
    const { result } = renderHook(() => useSelectedHomeId());
    expect(result.current).toBe('home-1');
  });

  it('useSelectedPantryId returns the selected pantry', () => {
    selectHomeAndPantry();
    const { result } = renderHook(() => useSelectedPantryId());
    expect(result.current).toBe('pantry-1');
  });

  it('useSelectedShoppingListId returns the selected list', () => {
    selectHomeAndPantry();
    const { result } = renderHook(() => useSelectedShoppingListId());
    expect(result.current).toBe('list-1');
  });

  it('useIsOnline follows the device connection', () => {
    const { result } = renderHook(() => useIsOnline());
    expect(result.current).toBe(true);

    act(() => {
      useStore.getState().setOffline();
    });

    expect(result.current).toBe(false);
  });

  it('useIsHydrated returns whether the store hydrated', () => {
    act(() => {
      useStore.getState().setHydrated(true);
    });
    const { result } = renderHook(() => useIsHydrated());
    expect(result.current).toBe(true);
  });

  it('useIsHomeSelectionReady returns the flag', () => {
    act(() => {
      useStore.getState().setIsHomeSelectionReady(true);
    });
    const { result } = renderHook(() => useIsHomeSelectionReady());
    expect(result.current).toBe(true);
  });

  it('useSetHomeAndPantry selects the home and pantry it is handed', () => {
    const { result } = renderHook(() => ({
      setHomeAndPantry: useSetHomeAndPantry(),
      homeId: useSelectedHomeId(),
      pantryId: useSelectedPantryId(),
    }));

    act(() => {
      result.current.setHomeAndPantry('home-2', 'pantry-2');
    });

    expect(result.current.homeId).toBe('home-2');
    expect(result.current.pantryId).toBe('pantry-2');
  });

  it('useSetIsHomeSelectionReady sets the flag', () => {
    const { result } = renderHook(() => ({
      setReady: useSetIsHomeSelectionReady(),
      ready: useIsHomeSelectionReady(),
    }));
    expect(result.current.ready).toBe(false);

    act(() => {
      result.current.setReady(true);
    });

    expect(result.current.ready).toBe(true);
  });
});

describe('computed hooks', () => {
  it('useCanAccessDevTools returns true when canAccessDevTools is true', () => {
    signIn({ canAccessDevTools: true });
    const { result } = renderHook(() => useCanAccessDevTools());
    expect(result.current).toBe(true);
  });

  it('useCanAccessDevTools returns false when canAccessDevTools is false', () => {
    signIn({ canAccessDevTools: false });
    const { result } = renderHook(() => useCanAccessDevTools());
    expect(result.current).toBe(false);
  });

  it('useCanAccessDevTools returns false when user is null', () => {
    const { result } = renderHook(() => useCanAccessDevTools());
    expect(result.current).toBeFalsy();
  });
});

describe('useNavigationState', () => {
  it('returns the stored state while a user is signed in', () => {
    signIn();
    act(() => {
      useStore.getState().setNavigationState('main_app');
    });
    const { result } = renderHook(() => useNavigationState());
    expect(result.current).toBe('main_app');
  });

  // The stored value catches up in RootNavigator's effect, one commit later;
  // reading `auth` here is what keeps the signed-in tree from rendering a
  // signed-out frame while the root stack tears it out.
  it.each([
    'main_app',
    'verification',
    'onboarding',
    'biometric_setup',
  ] as const)(
    'reads auth in the same render the user disappears from %s',
    navigationState => {
      act(() => {
        useStore.getState().setNavigationState(navigationState);
      });
      const { result } = renderHook(() => useNavigationState());
      expect(result.current).toBe('auth');
    },
  );

  it('keeps loading before hydration resolves, user or not', () => {
    act(() => {
      useStore.getState().setNavigationState('loading');
    });
    const { result } = renderHook(() => useNavigationState());
    expect(result.current).toBe('loading');
  });
});

describe('grouped hooks', () => {
  it('usePostLoginState returns the navigation state and its setter', () => {
    signIn();
    const { result } = renderHook(() => usePostLoginState());

    act(() => {
      result.current.setNavigationState('main_app');
    });

    expect(result.current.navigationState).toBe('main_app');
  });

  it('usePantryState returns pantry-related state and selects a pantry', () => {
    selectHomeAndPantry();
    const { result } = renderHook(() => usePantryState());
    expect(result.current.selectedPantryId).toBe('pantry-1');
    expect(result.current.selectedHomeId).toBe('home-1');

    act(() => {
      result.current.setSelectedPantryId('pantry-2');
    });

    expect(result.current.selectedPantryId).toBe('pantry-2');
  });

  it('useShoppingListState returns shopping list state', () => {
    selectHomeAndPantry();
    const { result } = renderHook(() => useShoppingListState());
    expect(result.current.selectedShoppingListId).toBe('list-1');
  });

  it('useHomeState returns home state and selects a home', () => {
    selectHomeAndPantry();
    const { result } = renderHook(() => useHomeState());
    expect(result.current.selectedHomeId).toBe('home-1');

    act(() => {
      result.current.setSelectedHomeId('home-2');
    });

    expect(result.current.selectedHomeId).toBe('home-2');
  });

  it('useNavigationUtils reads and writes the user navigation state', () => {
    signIn();
    const { result } = renderHook(() => ({
      utils: useNavigationUtils(),
      user: useUser(),
    }));

    act(() => {
      result.current.utils.setUserNavigationState('u1', {
        verificationSkipped: true,
      });
      result.current.utils.setOnboarded(false);
    });

    expect(result.current.utils.getUserNavigationState('u1')).toEqual({
      verificationSkipped: true,
    });
    expect(result.current.user?.isOnboarded).toBe(false);
  });
});
