import { renderHook, act } from '@testing-library/react-native';
import {
  useUserPreferences,
  useShowShoppingListImages,
} from '../useUserPreferences';
import { useStore } from '#store';
import {
  defaultUserPreferences,
  type UserPreferences,
} from '#store/slices/preferencesSlice';

const signIn = (id: string | null) =>
  useStore.setState({
    user: id
      ? { id, email: null, isEmailVerified: true, isOnboarded: true }
      : null,
  });

const holdPreferences = (map: Record<string, UserPreferences>) =>
  useStore.setState({ userPreferences: map });

const stored = () => useStore.getState().userPreferences;

beforeEach(() => {
  signIn('u1');
  holdPreferences({});
});

describe('useUserPreferences (settings)', () => {
  it('returns default preferences when no preferences set for user', () => {
    const { result } = renderHook(() => useUserPreferences());
    expect(result.current.preferences).toEqual(defaultUserPreferences);
  });

  it('returns stored preferences for the current user', () => {
    holdPreferences({ u1: { showShoppingListImages: false } });
    const { result } = renderHook(() => useUserPreferences());
    expect(result.current.preferences).toEqual({
      showShoppingListImages: false,
    });
  });

  it('returns default preferences when no user is logged in', () => {
    signIn(null);
    const { result } = renderHook(() => useUserPreferences());
    expect(result.current.preferences).toEqual(defaultUserPreferences);
  });

  describe('updatePreference', () => {
    it("stores the partial prefs under the user's id", () => {
      const { result } = renderHook(() => useUserPreferences());

      act(() => {
        result.current.updatePreference({ showShoppingListImages: false });
      });

      // A first write fills the rest from the defaults.
      const saved = {
        ...defaultUserPreferences,
        showShoppingListImages: false,
      };
      expect(stored()).toEqual({ u1: saved });
      expect(result.current.preferences).toEqual(saved);
    });

    it('does nothing when no user is logged in', () => {
      signIn(null);
      const { result } = renderHook(() => useUserPreferences());

      act(() => {
        result.current.updatePreference({ showShoppingListImages: false });
      });

      expect(stored()).toEqual({});
    });
  });

  describe('resetPreferences', () => {
    it("puts the current user's preferences back to the defaults", () => {
      holdPreferences({ u1: { showShoppingListImages: false } });
      const { result } = renderHook(() => useUserPreferences());

      act(() => {
        result.current.resetPreferences();
      });

      expect(stored()).toEqual({ u1: defaultUserPreferences });
    });

    it('does nothing when no user is logged in', () => {
      signIn(null);
      const { result } = renderHook(() => useUserPreferences());

      act(() => {
        result.current.resetPreferences();
      });

      expect(stored()).toEqual({});
    });
  });
});

describe('useShowShoppingListImages', () => {
  it('returns default value when no user is logged in', () => {
    signIn(null);
    const { result } = renderHook(() => useShowShoppingListImages());
    expect(result.current).toBe(defaultUserPreferences.showShoppingListImages);
  });

  it('returns default value when no preferences set for user', () => {
    const { result } = renderHook(() => useShowShoppingListImages());
    expect(result.current).toBe(defaultUserPreferences.showShoppingListImages);
  });

  it('returns stored showShoppingListImages value', () => {
    holdPreferences({ u1: { showShoppingListImages: false } });
    const { result } = renderHook(() => useShowShoppingListImages());
    expect(result.current).toBe(false);
  });

  it('returns value for the correct user', () => {
    signIn('u2');
    holdPreferences({
      u1: { showShoppingListImages: false },
      u2: { showShoppingListImages: true },
    });
    const { result } = renderHook(() => useShowShoppingListImages());
    expect(result.current).toBe(true);
  });
});
