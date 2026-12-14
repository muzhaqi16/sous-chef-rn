import { renderHook } from '@testing-library/react-native';
import { useStore } from '#store';
import { useBiometricBackoff } from '../useBiometricBackoff';

afterEach(() => useStore.setState({ biometricRetryAt: 0 }));

it('holds the biometric sign-in until the deadline a refusal set, in whole seconds', () => {
  useStore.setState({ biometricRetryAt: Date.now() + 4_500 });

  const { result } = renderHook(() => useBiometricBackoff());

  expect(result.current).toEqual({ countdown: 5, canAttempt: false });
});

it('lets the biometric sign-in through with no hold standing', () => {
  const { result } = renderHook(() => useBiometricBackoff());

  expect(result.current).toEqual({ countdown: 0, canAttempt: true });
});
