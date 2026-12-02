import { renderHook } from '@testing-library/react-native';
import type { RootState } from '#store/index';
import type { DeepLinkAction } from '#store/slices/navigationSlice';
import type { NavigationState } from '#store/slices/appSlice';
import { useDeepLinkRouter } from '../useDeepLinkRouter';
import { getI18n } from '#i18n/config';
import { memoryIntents } from '#/test-utils/memoryPlatform';
import { useInstallReferralStore } from '#store/installReferralStore';

const mockToJoinHomeByCode = jest.spyOn(memoryIntents(), 'toJoinHomeByCode');
const mockToJoinByShareCode = jest.spyOn(memoryIntents(), 'toJoinByShareCode');

const mockClearPending = jest.fn();
let mockIsHydrated = true;
let mockSignedIn = true;
let mockNavigation: NavigationState = 'main_app';
let mockPending: DeepLinkAction | null = null;

jest.mock('#store/useAppStore', () => ({
  useAppStore: <T>(selector: (state: RootState) => T): T =>
    selector({
      user: mockSignedIn
        ? { id: 'u1', email: 'a@b.c', emailVerified: true, onBoarded: true }
        : null,
      accessToken: mockSignedIn ? 'token' : null,
      pendingDeepLinkAction: mockPending,
      clearPendingDeepLinkAction: mockClearPending,
    } as Partial<RootState> as RootState),
  useIsHydrated: () => mockIsHydrated,
  useNavigationState: () => (mockSignedIn ? mockNavigation : 'auth'),
}));

describe('useDeepLinkRouter', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsHydrated = true;
    mockSignedIn = true;
    mockNavigation = 'main_app';
    mockPending = null;
    useInstallReferralStore.setState({ pendingJoin: null });
  });

  it('replays a pending join_list once authenticated', () => {
    mockPending = { type: 'join_list', code: 'LIST123', timestamp: Date.now() };

    renderHook(() => useDeepLinkRouter());

    expect(mockToJoinByShareCode).toHaveBeenCalledWith('LIST123');
    expect(mockClearPending).toHaveBeenCalled();
  });

  it('replays a pending join_home once authenticated, with its landing list', () => {
    mockPending = {
      type: 'join_home',
      code: 'HOME123',
      landingListId: 'list-7',
      timestamp: Date.now(),
    };

    renderHook(() => useDeepLinkRouter());

    expect(mockToJoinHomeByCode).toHaveBeenCalledWith('HOME123', 'list-7');
    expect(mockClearPending).toHaveBeenCalled();
  });

  it('keeps the action queued while logged out', () => {
    mockSignedIn = false;
    mockPending = { type: 'join_home', code: 'HOME123', timestamp: Date.now() };

    renderHook(() => useDeepLinkRouter());

    expect(mockToJoinHomeByCode).not.toHaveBeenCalled();
    expect(mockClearPending).not.toHaveBeenCalled();
  });

  it.each<NavigationState>(['verification', 'onboarding', 'biometric_setup'])(
    'waits behind the %s gate',
    gate => {
      mockNavigation = gate;
      mockPending = {
        type: 'join_home',
        code: 'HOME123',
        timestamp: Date.now(),
      };

      renderHook(() => useDeepLinkRouter());

      expect(mockToJoinHomeByCode).not.toHaveBeenCalled();
      expect(mockClearPending).not.toHaveBeenCalled();
    },
  );

  it('waits for hydration', () => {
    mockIsHydrated = false;
    mockPending = { type: 'join_list', code: 'LIST123', timestamp: Date.now() };

    renderHook(() => useDeepLinkRouter());

    expect(mockToJoinByShareCode).not.toHaveBeenCalled();
    expect(mockClearPending).not.toHaveBeenCalled();
  });

  it('discards a stale action with localized copy', () => {
    const { toastService } = jest.requireMock('#services/toastService');
    mockPending = {
      type: 'join_home',
      code: 'HOME123',
      timestamp: Date.now() - 6 * 60 * 1000,
    };

    renderHook(() => useDeepLinkRouter());

    expect(mockToJoinHomeByCode).not.toHaveBeenCalled();
    expect(toastService.warning).toHaveBeenCalledWith(
      getI18n().t('joinLink.staleHome'),
    );
    expect(mockClearPending).toHaveBeenCalled();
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
      mockSignedIn = false;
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
      mockNavigation = 'verification';
      const { rerender } = renderHook(() => useDeepLinkRouter());
      mockNavigation = 'onboarding';
      rerender({});

      expect(mockToJoinHomeByCode).not.toHaveBeenCalled();

      mockNavigation = 'main_app';
      rerender({});

      expect(mockToJoinHomeByCode).toHaveBeenCalledWith('HOME9', 'L7');
      expect(useInstallReferralStore.getState().pendingJoin).toBeNull();
    });

    it('is replaced by a link tapped since', () => {
      mockPending = { type: 'join_list', code: 'LIST1', timestamp: Date.now() };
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
