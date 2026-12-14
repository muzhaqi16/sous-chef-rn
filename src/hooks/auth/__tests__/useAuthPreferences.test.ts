import { renderHook, act } from '@testing-library/react-native';
import { useStore } from '#store';
import { useAuthPreferences } from '../useAuthPreferences';

const navigationOf = (userId: string) =>
  useStore.getState().getUserNavigationState(userId);

beforeEach(() => {
  useStore.setState({
    user: {
      id: 'u1',
      email: 'test@test.com',
      isEmailVerified: true,
      isOnboarded: true,
    },
    userNavigationStates: {},
  });
});

describe('useAuthPreferences', () => {
  describe('markBiometricDeclined', () => {
    it('sets biometricDeclinedPermanently for current user', () => {
      const { result } = renderHook(() => useAuthPreferences());

      act(() => {
        result.current.markBiometricDeclined();
      });

      expect(navigationOf('u1')).toEqual({
        biometricDeclinedPermanently: true,
      });
    });

    it('uses provided userId', () => {
      const { result } = renderHook(() => useAuthPreferences());

      act(() => {
        result.current.markBiometricDeclined('u2');
      });

      expect(navigationOf('u2')).toEqual({
        biometricDeclinedPermanently: true,
      });
      expect(navigationOf('u1')).toBeNull();
    });

    it('does nothing when no user and no userId', () => {
      useStore.setState({ user: null });
      const { result } = renderHook(() => useAuthPreferences());

      act(() => {
        result.current.markBiometricDeclined();
      });

      expect(useStore.getState().userNavigationStates).toEqual({});
    });
  });

  describe('markBiometricEnabled', () => {
    it('clears the decline flags for the current user', () => {
      const { result } = renderHook(() => useAuthPreferences());

      act(() => {
        result.current.markBiometricDeclined();
        result.current.markBiometricEnabled();
      });

      expect(navigationOf('u1')).toEqual({
        biometricDeclinedPermanently: false,
      });
    });
  });

  describe('markCredentialPromptDeclined', () => {
    it('records that the credential prompt was declined', () => {
      const { result } = renderHook(() => useAuthPreferences());

      act(() => {
        result.current.markCredentialPromptDeclined();
      });

      expect(navigationOf('u1')).toEqual({ credentialPromptDeclined: true });
    });
  });
});
