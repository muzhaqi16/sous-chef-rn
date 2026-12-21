import { act, screen } from '@testing-library/react-native';
import { useStore } from '#store';
import type { NavigationState } from '#store/slices/appSlice';
import { useDeepLinkRouter } from '../useDeepLinkRouter';
import { getI18n } from '#i18n/config';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import {
  renderHookOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { useInstallReferralStore } from '#store/installReferralStore';
import { toastService } from '#services/toastService';

/** The router on a screen that can open either join screen. */
const renderRouter = () =>
  renderHookOnDevice(() => useDeepLinkRouter(), {
    screens: {
      JoinHomeByCode: standIn,
      JoinByShareCode: standIn,
      JoinByLink: standIn,
    },
  });

/** The join-home stand-in for `joinCode`, landing on `list`. */
/** The `route` stand-in the router opened, whatever its code, on top or not. */
const opened = (route: 'JoinHomeByCode' | 'JoinByShareCode') =>
  screen.queryByText(new RegExp(`^${route}`), { includeHiddenElements: true });

const SIGNED_IN = {
  id: 'u1',
  email: 'a@b.c',
  isEmailVerified: true,
  isOnboarded: true,
};

const pending = () => useStore.getState().pendingDeepLinkAction;

describe('useDeepLinkRouter', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useStore.setState({
      isHydrated: true,
      user: SIGNED_IN,
      navigationState: 'main_app',
      pendingDeepLinkAction: null,
    });
    useInstallReferralStore.setState({ pendingJoin: null });
  });

  it('replays a pending join_list once authenticated', () => {
    useStore.setState({
      pendingDeepLinkAction: {
        type: 'join_list',
        code: 'LIST123',
        timestamp: Date.now(),
      },
    });

    renderRouter();

    expect(
      screen.getByText(
        standInText('JoinByShareCode', { shareCode: 'LIST123' }),
      ),
    ).toBeVisible();
    expect(pending()).toBeNull();
  });

  it('replays a link whose kind the server says, once authenticated', () => {
    useStore.setState({
      pendingDeepLinkAction: {
        type: 'join_link',
        code: 'LINK123',
        timestamp: Date.now(),
      },
    });

    renderRouter();

    expect(
      screen.getByText(standInText('JoinByLink', { code: 'LINK123' })),
    ).toBeVisible();
    expect(pending()).toBeNull();
  });

  it('keeps a join waiting while the app is used without an account', () => {
    useStore.setState({
      user: null,
      pendingDeepLinkAction: {
        type: 'join_list',
        code: 'LIST123',
        timestamp: Date.now(),
      },
    });

    renderHookOnDevice(() => useDeepLinkRouter(), {
      seed: [aDeviceProfile()],
      screens: { JoinByShareCode: standIn },
    });

    expect(opened('JoinByShareCode')).toBeNull();
    expect(pending()).not.toBeNull();
  });

  it('replays a pending join_home once authenticated, with its landing list', () => {
    useStore.setState({
      pendingDeepLinkAction: {
        type: 'join_home',
        code: 'HOME123',
        landingListId: 'list-7',
        timestamp: Date.now(),
      },
    });

    renderRouter();

    expect(
      screen.getByText(
        standInText('JoinHomeByCode', { joinCode: 'HOME123', list: 'list-7' }),
      ),
    ).toBeVisible();
    expect(pending()).toBeNull();
  });

  it('keeps the action queued while logged out', () => {
    useStore.setState({
      user: null,
      pendingDeepLinkAction: {
        type: 'join_home',
        code: 'HOME123',
        timestamp: Date.now(),
      },
    });

    renderRouter();

    expect(opened('JoinHomeByCode')).toBeNull();
    expect(pending()).not.toBeNull();
  });

  it.each<NavigationState>(['verification', 'onboarding', 'biometric_setup'])(
    'waits behind the %s gate',
    gate => {
      useStore.setState({
        navigationState: gate,
        pendingDeepLinkAction: {
          type: 'join_home',
          code: 'HOME123',
          timestamp: Date.now(),
        },
      });

      renderRouter();

      expect(opened('JoinHomeByCode')).toBeNull();
      expect(pending()).not.toBeNull();
    },
  );

  it('waits for hydration', () => {
    useStore.setState({
      isHydrated: false,
      pendingDeepLinkAction: {
        type: 'join_list',
        code: 'LIST123',
        timestamp: Date.now(),
      },
    });

    renderRouter();

    expect(opened('JoinByShareCode')).toBeNull();
    expect(pending()).not.toBeNull();
  });

  it('discards a stale action with localized copy', () => {
    useStore.setState({
      pendingDeepLinkAction: {
        type: 'join_home',
        code: 'HOME123',
        timestamp: Date.now() - 6 * 60 * 1000,
      },
    });

    renderRouter();

    expect(opened('JoinHomeByCode')).toBeNull();
    expect(toastService.warning).toHaveBeenCalledWith(
      getI18n().t('joinLink.staleHome'),
    );
    expect(pending()).toBeNull();
  });

  describe('a join an invite link carried through the install', () => {
    it('opens once in the app, however long sign-up took, and is taken', () => {
      useInstallReferralStore.setState({
        pendingJoin: { type: 'join_list', code: 'LIST9' },
      });

      renderRouter();

      expect(
        screen.getByText(
          standInText('JoinByShareCode', { shareCode: 'LIST9' }),
        ),
      ).toBeVisible();
      expect(useInstallReferralStore.getState().pendingJoin).toBeNull();
    });

    it('waits for a sign-in', () => {
      useStore.setState({ user: null });
      useInstallReferralStore.setState({
        pendingJoin: { type: 'join_home', code: 'HOME9' },
      });

      renderRouter();

      expect(opened('JoinHomeByCode')).toBeNull();
      expect(useInstallReferralStore.getState().pendingJoin).toEqual({
        type: 'join_home',
        code: 'HOME9',
      });
    });

    it('waits for a new account to pass verification and onboarding', () => {
      useInstallReferralStore.setState({
        pendingJoin: { type: 'join_home', code: 'HOME9', landingListId: 'L7' },
      });
      useStore.setState({ navigationState: 'verification' });
      renderRouter();
      act(() => {
        useStore.setState({ navigationState: 'onboarding' });
      });

      expect(opened('JoinHomeByCode')).toBeNull();

      act(() => {
        useStore.setState({ navigationState: 'main_app' });
      });

      expect(
        screen.getByText(
          standInText('JoinHomeByCode', { joinCode: 'HOME9', list: 'L7' }),
        ),
      ).toBeVisible();
      expect(useInstallReferralStore.getState().pendingJoin).toBeNull();
    });

    it('is replaced by a link tapped since', () => {
      useStore.setState({
        pendingDeepLinkAction: {
          type: 'join_list',
          code: 'LIST1',
          timestamp: Date.now(),
        },
      });
      useInstallReferralStore.setState({
        pendingJoin: { type: 'join_home', code: 'HOME9' },
      });

      renderRouter();

      expect(
        screen.getByText(
          standInText('JoinByShareCode', { shareCode: 'LIST1' }),
        ),
      ).toBeVisible();
      expect(opened('JoinHomeByCode')).toBeNull();
      expect(useInstallReferralStore.getState().pendingJoin).toBeNull();
    });
  });
});
