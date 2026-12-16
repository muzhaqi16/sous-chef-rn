import { act, screen } from '@testing-library/react-native';
import {
  renderHookOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { useAuthNavigation } from '../useAuthNavigation';

describe('useAuthNavigation', () => {
  describe('auth stack navigation', () => {
    it.each([
      ['navigateToForgotPassword', 'ForgotPassword'],
      ['navigateToLogin', 'Login'],
      ['navigateToSignUp', 'SignUp'],
    ] as const)('%s opens the %s screen', (move, opened) => {
      const { result } = renderHookOnDevice(() => useAuthNavigation(), {
        screens: { Auth: standIn },
      });

      act(() => {
        result.current[move]();
      });

      expect(
        screen.getByText(standInText('Auth', { screen: opened })),
      ).toBeVisible();
    });
  });
});
