import { renderHook, act, screen } from '@testing-library/react-native';
import {
  renderHookOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { alertService } from '#services/alertService';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { t } from '#i18n';
import {
  useEmailVerificationActions,
  useVerifiedEmailGate,
} from '../useEmailVerification';
import { useStore } from '#store';

const signIn = ({ isEmailVerified }: { isEmailVerified: boolean }) =>
  useStore.setState({
    user: {
      id: 'u1',
      email: 'a@example.com',
      isEmailVerified,
      isOnboarded: true,
    },
    userNavigationStates: {},
  });

/** The gate on a screen that can open verification. */
const renderGate = () =>
  renderHookOnDevice(() => useVerifiedEmailGate(), {
    screens: { VerifyEmail: standIn },
  });

beforeEach(() => {
  jest.clearAllMocks();
  signIn({ isEmailVerified: true });
});

describe('useEmailVerificationActions', () => {
  it('flags verification as skipped for the signed-in user', () => {
    const { result } = renderHook(() => useEmailVerificationActions());

    act(() => result.current.skipVerification());

    expect(useStore.getState().getUserNavigationState('u1')).toEqual({
      verificationSkipped: true,
    });
  });

  it('does nothing without a signed-in user', () => {
    useStore.setState({ user: null });
    const { result } = renderHook(() => useEmailVerificationActions());

    act(() => result.current.skipVerification());

    expect(useStore.getState().userNavigationStates).toEqual({});
  });
});

describe('useVerifiedEmailGate', () => {
  it('allows the action when the address is verified', () => {
    const { result } = renderGate();

    expect(result.current.requireVerifiedEmail()).toBe(true);
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('offers an account to someone using the app without one', () => {
    const { result } = renderHookOnDevice(() => useVerifiedEmailGate(), {
      seed: [aDeviceProfile()],
    });

    expect(result.current.requireVerifiedEmail()).toBe(false);
    expect(alertService.alert).toHaveBeenCalledWith(
      t('withoutAccount.neededTitle'),
      t('withoutAccount.neededBody'),
      expect.any(Array),
    );
  });

  it('blocks the action and explains why when unverified', () => {
    signIn({ isEmailVerified: false });
    const { result } = renderGate();

    expect(result.current.requireVerifiedEmail()).toBe(false);
    expect(alertService.alert).toHaveBeenCalledWith(
      'Verify your email first',
      expect.stringContaining('verified email'),
      expect.any(Array),
    );
  });

  it('offers a route into verification from the block message', () => {
    signIn({ isEmailVerified: false });
    const navigationBefore = useStore.getState().navigationState;
    const { result } = renderGate();

    act(() => {
      result.current.requireVerifiedEmail();
    });

    const buttons = (alertService.alert as jest.Mock).mock.lastCall?.[2] as {
      text: string;
      onPress?: () => void;
    }[];
    act(() => buttons.find(b => b.text === 'Verify Now')?.onPress?.());

    // A PUSH over the app, never the root navigator's `verification` group:
    // swapping groups here would strand the user on Home after verifying and
    // leave sign-out as the only way back.
    expect(screen.getByText(standInText('VerifyEmail'))).toBeVisible();
    expect(useStore.getState().navigationState).toBe(navigationBefore);
  });
});
