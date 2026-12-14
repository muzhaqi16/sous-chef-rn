import { act, renderHook } from '@testing-library/react-native';
import { useStore } from '#store';
import type { NavigationState } from '#store/slices/appSlice';
import { useDeepLinkRouter } from '../useDeepLinkRouter';
import { getI18n } from '#i18n/config';
import { memoryIntents } from '#/test-utils/memoryPlatform';
import { useInstallReferralStore } from '#store/installReferralStore';

const mockToJoinHomeByCode = jest.spyOn(memoryIntents(), 'toJoinHomeByCode');
const mockToJoinByShareCode = jest.spyOn(memoryIntents(), 'toJoinByShareCode');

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

    renderHook(() => useDeepLinkRouter());

    expect(mockToJoinByShareCode).toHaveBeenCalledWith('LIST123');
    expect(pending()).toBeNull();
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

    renderHook(() => useDeepLinkRouter());

    expect(mockToJoinHomeByCode).toHaveBeenCalledWith('HOME123', 'list-7');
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

    renderHook(() => useDeepLinkRouter());

    expect(mockToJoinHomeByCode).not.toHaveBeenCalled();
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

      renderHook(() => useDeepLinkRouter());

      expect(mockToJoinHomeByCode).not.toHaveBeenCalled();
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

    renderHook(() => useDeepLinkRouter());

    expect(mockToJoinByShareCode).not.toHaveBeenCalled();
    expect(pending()).not.toBeNull();
  });

  it('discards a stale action with localized copy', () => {
    const { toastService } = jest.requireMock('#services/toastService');
    useStore.setState({
      pendingDeepLinkAction: {
        type: 'join_home',
        code: 'HOME123',
        timestamp: Date.now() - 6 * 60 * 1000,
      },
    });

    renderHook(() => useDeepLinkRouter());

    expect(mockToJoinHomeByCode).not.toHaveBeenCalled();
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

      renderHook(() => useDeepLinkRouter());

      expect(mockToJoinByShareCode).toHaveBeenCalledWith('LIST9');
      expect(useInstallReferralStore.getState().pendingJoin).toBeNull();
    });

    it('waits for a sign-in', () => {
      useStore.setState({ user: null });
      useInstallReferralStore.setState({
        pendingJoin: { type: 'join_home', code: 'HOME9' },
      });

      renderHook(() => useDeepLinkRouter());

      expect(mockToJoinHomeByCode).not.toHaveBeenCalled();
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
      renderHook(() => useDeepLinkRouter());
      act(() => {
        useStore.setState({ navigationState: 'onboarding' });
      });

      expect(mockToJoinHomeByCode).not.toHaveBeenCalled();

      act(() => {
        useStore.setState({ navigationState: 'main_app' });
      });

      expect(mockToJoinHomeByCode).toHaveBeenCalledWith('HOME9', 'L7');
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

      renderHook(() => useDeepLinkRouter());

      expect(mockToJoinByShareCode).toHaveBeenCalledWith('LIST1');
      expect(mockToJoinHomeByCode).not.toHaveBeenCalled();
      expect(useInstallReferralStore.getState().pendingJoin).toBeNull();
    });
  });
});
