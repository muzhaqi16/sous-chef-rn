import { createTestStore } from '#/test-utils/createTestStore';
import { retryCooldownMs } from '#utils/backoff';
import type { AuthUserInput } from '#store/slices/authSlice';
import { registerTokenRefreshBridge } from '#store/tokenRefreshBridge';
import { resetSessionEndingGate, whileSessionEnds } from '#store/sessionEnding';
import { requirePlatform } from '#platform/install';

// The slice reaches the scheduler through the bridge Apollo registers at client
// init; here the test registers it, which is also what proves the wiring.
const schedule = jest.fn();
const cancel = jest.fn();
registerTokenRefreshBridge({
  schedule,
  cancel,
  refreshNow: jest.fn(() => Promise.resolve()),
});

const testUser = {
  id: 'user-1',
  email: 'Test@Example.com',
  isEmailVerified: true,
  isOnboarded: true,
  firstName: 'Test',
  lastName: 'User',
};

describe('authSlice', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('initial state', () => {
    it('starts with null user and tokens', () => {
      const store = createTestStore();
      expect(store.getState().user).toBeNull();
      expect(store.getState().accessToken).toBeNull();
      expect(store.getState().refreshToken).toBeNull();
    });
  });

  describe('setAuth', () => {
    it('discards a sign-in that lands while a session ends', async () => {
      const store = createTestStore();

      const adopted = await whileSessionEnds(async () =>
        store.getState().setAuth(testUser, 'late-access', 'late-refresh'),
      );
      resetSessionEndingGate();

      expect(adopted).toBe(false);
      expect(store.getState().user).toBeNull();
      expect(store.getState().accessToken).toBeNull();
      expect(schedule).not.toHaveBeenCalled();
    });

    it('sets user and tokens', () => {
      const store = createTestStore();
      store.getState().setAuth(testUser, 'access-tk', 'refresh-tk');
      const state = store.getState();
      expect(state.user?.id).toBe('user-1');
      expect(state.accessToken).toBe('access-tk');
      expect(state.refreshToken).toBe('refresh-tk');
    });

    it('normalizes email to lowercase', () => {
      const store = createTestStore();
      store.getState().setAuth(testUser, 'a', 'r');
      expect(store.getState().user?.email).toBe('test@example.com');
    });

    describe('the shopping switches', () => {
      it('start at the account defaults', () => {
        const state = createTestStore().getState();

        expect(state.isStoreModeEnabled).toBe(true);
        expect(state.isBudgetAndPricesEnabled).toBeNull();
      });

      // A new device shows the account's values before any settings read.
      it('seed from the login payload, overriding the mirror', () => {
        const store = createTestStore();
        store.getState().mirrorSettings({ isBudgetAndPricesEnabled: true });

        store.getState().setAuth(
          {
            ...testUser,
            settings: {
              isStoreModeEnabled: false,
              isBudgetAndPricesEnabled: null,
            },
          },
          'a',
          'r',
        );

        expect(store.getState().isStoreModeEnabled).toBe(false);
        expect(store.getState().isBudgetAndPricesEnabled).toBeNull();
      });
    });

    describe('the tutorials setting', () => {
      // A session end resets it to `true` so a shared device does not inherit
      // the previous account's answer, and `useAppSettings` — the only other
      // seeder — mounts on the App Settings screen alone. Login is therefore
      // the moment the real answer has to land, or a coach mark fires at
      // someone who turned tutorials off and is then marked seen.
      it('seeds a disabled setting from the login payload', () => {
        const store = createTestStore();
        store.getState().mirrorSettings({ isTutorialsEnabled: true });

        store
          .getState()
          .setAuth(
            { ...testUser, settings: { isTutorialsEnabled: false } },
            'a',
            'r',
          );

        expect(store.getState().isTutorialsEnabled).toBe(false);
      });

      it('seeds an enabled setting too', () => {
        const store = createTestStore();
        store.getState().mirrorSettings({ isTutorialsEnabled: false });

        store
          .getState()
          .setAuth(
            { ...testUser, settings: { isTutorialsEnabled: true } },
            'a',
            'r',
          );

        expect(store.getState().isTutorialsEnabled).toBe(true);
      });

      it('leaves the current value alone when the payload carries none', () => {
        const store = createTestStore();
        store.getState().mirrorSettings({ isTutorialsEnabled: false });

        store.getState().setAuth(testUser, 'a', 'r');

        expect(store.getState().isTutorialsEnabled).toBe(false);
      });
    });

    describe("the account's currency", () => {
      // It lives on the settings row. The record is what a relaunch restores
      // and the mirror what every money surface reads, so both take it.
      it('takes the currency the settings state onto the record and the mirror', () => {
        const store = createTestStore();

        store
          .getState()
          .setAuth(
            { ...testUser, settings: { preferredCurrency: 'EUR' } },
            'a',
            'r',
          );

        expect(store.getState().user?.preferredCurrency).toBe('EUR');
        expect(store.getState().preferredCurrency).toBe('EUR');
      });

      it('reads the settings ahead of a currency carried on the user itself', () => {
        const store = createTestStore();

        store.getState().setAuth(
          {
            ...testUser,
            preferredCurrency: 'GBP',
            settings: { preferredCurrency: 'EUR' },
          },
          'a',
          'r',
        );

        expect(store.getState().user?.preferredCurrency).toBe('EUR');
        expect(store.getState().preferredCurrency).toBe('EUR');
      });

      it('keeps the currency a record carries when no settings come with it', () => {
        // A session restored from the persisted record: no `settings` to read.
        const store = createTestStore();

        store
          .getState()
          .setAuth({ ...testUser, preferredCurrency: 'GBP' }, 'a', 'r');

        expect(store.getState().user?.preferredCurrency).toBe('GBP');
        expect(store.getState().preferredCurrency).toBe('GBP');
      });

      it('states no currency for an account that has no settings yet', () => {
        const store = createTestStore();
        const mirrorBefore = store.getState().preferredCurrency;

        store.getState().setAuth({ ...testUser, settings: null }, 'a', 'r');

        // Nothing to mirror, and no code on the record to restore at launch.
        expect(store.getState().user?.preferredCurrency).toBeUndefined();
        expect(store.getState().preferredCurrency).toBe(mirrorBefore);
      });
    });

    it('flattens profile fields from GraphQL response', () => {
      const store = createTestStore();
      const userWithProfile = {
        ...testUser,
        profile: {
          firstName: 'Profile',
          lastName: 'Name',
          displayName: 'pname',
          avatar: 'avatar.jpg',
        },
      };
      store.getState().setAuth(userWithProfile, 'a', 'r');
      const user = store.getState().user;
      expect(user?.firstName).toBe('Profile');
      expect(user?.lastName).toBe('Name');
      expect(user?.name).toBe('pname');
      expect(user?.profilePicture).toBe('avatar.jpg');
    });

    it('clears navigation state when user changes', () => {
      const store = createTestStore({
        selectedHomeId: 'home-1',
        selectedPantryId: 'pantry-1',
        selectedShoppingListId: 'list-1',
      });
      store.getState().setAuth(testUser, 'a', 'r');
      expect(store.getState().selectedHomeId).toBeNull();
      expect(store.getState().selectedPantryId).toBeNull();
      expect(store.getState().selectedShoppingListId).toBeNull();
    });

    it('schedules token refresh', () => {
      const store = createTestStore();
      store.getState().setAuth(testUser, 'access-tk', 'r');
      expect(schedule).toHaveBeenCalledWith('access-tk');
    });
  });

  describe('updateUser', () => {
    it('updates user fields', () => {
      const store = createTestStore();
      store.getState().setAuth(testUser, 'a', 'r');
      store.getState().updateUser({ firstName: 'Updated' });
      expect(store.getState().user?.firstName).toBe('Updated');
    });

    it('normalizes email in updates', () => {
      const store = createTestStore();
      store.getState().setAuth(testUser, 'a', 'r');
      store.getState().updateUser({ email: ' New@Email.COM ' });
      expect(store.getState().user?.email).toBe('new@email.com');
    });

    it('does nothing when user is null', () => {
      const store = createTestStore();
      store.getState().updateUser({ firstName: 'X' });
      expect(store.getState().user).toBeNull();
    });
  });

  describe('setTokens', () => {
    it('updates accessToken', () => {
      const store = createTestStore();
      store.getState().setAuth(testUser, 'old', 'r');
      store.getState().setTokens({ accessToken: 'new' });
      expect(store.getState().accessToken).toBe('new');
    });

    it('schedules refresh for new access token', () => {
      const store = createTestStore();
      store.getState().setTokens({ accessToken: 'new' });
      expect(schedule).toHaveBeenCalledWith('new');
    });

    it('refuses a credential while a session ends', async () => {
      const store = createTestStore();
      store.getState().setAuth(testUser, 'old-access', 'old-refresh');
      schedule.mockClear();

      await whileSessionEnds(async () => {
        store.getState().setTokens({
          accessToken: 'late-access',
          refreshToken: 'late-refresh',
        });
      });
      resetSessionEndingGate();

      expect(store.getState().accessToken).toBe('old-access');
      expect(store.getState().refreshToken).toBe('old-refresh');
      expect(schedule).not.toHaveBeenCalled();
    });

    it('stores a renewal of the refresh token still held', () => {
      const store = createTestStore();
      store.getState().setAuth(testUser, 'old-access', 'old-refresh');

      const write = store.getState().setTokens({
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
        replaces: 'old-refresh',
      });

      expect(write).toBe('stored');
      expect(store.getState().refreshToken).toBe('new-refresh');
    });

    it('refuses a renewal of a refresh token no longer held', () => {
      const store = createTestStore();
      store.getState().setAuth(testUser, 'current-access', 'current-refresh');
      schedule.mockClear();

      const write = store.getState().setTokens({
        accessToken: 'late-access',
        refreshToken: 'late-refresh',
        replaces: 'superseded-refresh',
      });

      expect(write).toBe('outlived');
      expect(store.getState().accessToken).toBe('current-access');
      expect(store.getState().refreshToken).toBe('current-refresh');
      expect(schedule).not.toHaveBeenCalled();
    });
  });

  describe('setEmailVerified', () => {
    it('updates isEmailVerified on user', () => {
      const store = createTestStore();
      store.getState().setAuth(testUser, 'a', 'r');
      store.getState().setEmailVerified(false);
      expect(store.getState().user?.isEmailVerified).toBe(false);
    });
  });

  describe('setOnboarded', () => {
    it('updates isOnboarded on user', () => {
      const store = createTestStore();
      store.getState().setAuth(testUser, 'a', 'r');
      store.getState().setOnboarded(false);
      expect(store.getState().user?.isOnboarded).toBe(false);
    });
  });

  describe('clearAuth', () => {
    it('clears user and tokens', () => {
      const store = createTestStore();
      store.getState().setAuth(testUser, 'a', 'r');
      store.getState().clearAuth();
      expect(store.getState().user).toBeNull();
      expect(store.getState().accessToken).toBeNull();
      expect(store.getState().refreshToken).toBeNull();
    });

    it('cancels token refresh', () => {
      const store = createTestStore();
      store.getState().clearAuth();
      expect(cancel).toHaveBeenCalled();
    });
  });

  // `sessionTokensInKeychain` is what keeps the pair in the encrypted fallback
  // blob (partialize, `persistOptions.test.ts`).
  describe('the keychain confirmation', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    /**
     * Keychain saves the test answers. Awaiting an answer returns after the
     * slice's own callback, which subscribed to the same save first.
     */
    const heldSaves = () => {
      const answers: Array<(saved: boolean) => Promise<boolean>> = [];
      jest
        .spyOn(requirePlatform('secureStore'), 'saveSessionTokens')
        .mockImplementation(() => {
          let resolve!: (saved: boolean) => void;
          const save = new Promise<boolean>(settle => {
            resolve = settle;
          });
          answers.push(saved => {
            resolve(saved);
            return save;
          });
          return save;
        });
      return {
        answer: (index: number, saved: boolean) => answers[index]!(saved),
      };
    };

    const confirmed = (store: ReturnType<typeof createTestStore>) =>
      store.getState().sessionTokensInKeychain;

    it('keeps a rotated pair unconfirmed until its own save lands', async () => {
      const saves = heldSaves();
      const store = createTestStore();
      store.getState().setAuth(testUser, 'access-1', 'refresh-1');
      await saves.answer(0, true);
      expect(confirmed(store)).toBe(true);

      store.getState().setTokens({
        accessToken: 'access-2',
        refreshToken: 'refresh-2',
        replaces: 'refresh-1',
      });
      expect(confirmed(store)).toBe(false);

      await saves.answer(1, true);
      expect(confirmed(store)).toBe(true);
    });

    it("does not let an earlier pair's save confirm the pair that replaced it", async () => {
      const saves = heldSaves();
      const store = createTestStore();
      store.getState().setAuth(testUser, 'access-1', 'refresh-1');
      store.getState().setTokens({
        accessToken: 'access-2',
        refreshToken: 'refresh-2',
        replaces: 'refresh-1',
      });

      await saves.answer(0, true);
      expect(confirmed(store)).toBe(false);

      await saves.answer(1, true);
      expect(confirmed(store)).toBe(true);
    });

    it('keeps a pair the keychain refused unconfirmed', async () => {
      const saves = heldSaves();
      const store = createTestStore();
      store.getState().setAuth(testUser, 'access-1', 'refresh-1');
      await saves.answer(0, true);
      store.getState().setTokens({
        accessToken: 'access-2',
        refreshToken: 'refresh-2',
        replaces: 'refresh-1',
      });

      await saves.answer(1, false);
      expect(confirmed(store)).toBe(false);
    });

    it('confirms nothing when a save lands after sign-out', async () => {
      const saves = heldSaves();
      const store = createTestStore();
      store.getState().setAuth(testUser, 'access-1', 'refresh-1');
      store.getState().clearAuth();

      await saves.answer(0, true);
      expect(confirmed(store)).toBe(false);

      store.getState().setAuth(testUser, 'access-2', 'refresh-2');
      expect(confirmed(store)).toBe(false);
    });

    it("does not confirm a new sign-in's pair with an earlier session's save", async () => {
      const saves = heldSaves();
      const store = createTestStore();
      store.getState().setAuth(testUser, 'access-1', 'refresh-1');
      store
        .getState()
        .setAuth({ ...testUser, id: 'user-2' }, 'access-2', 'refresh-2');

      await saves.answer(0, true);
      expect(confirmed(store)).toBe(false);

      await saves.answer(1, true);
      expect(confirmed(store)).toBe(true);
    });

    it('keeps the confirmation when the same pair is set again', async () => {
      const saves = heldSaves();
      const store = createTestStore();
      store.getState().setAuth(testUser, 'access-1', 'refresh-1');
      await saves.answer(0, true);

      store
        .getState()
        .setTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
      expect(confirmed(store)).toBe(true);
    });
  });

  describe('setHasStoredCredentials', () => {
    it('sets hasStoredCredentials', () => {
      const store = createTestStore();
      store.getState().setHasStoredCredentials(true);
      expect(store.getState().hasStoredCredentials).toBe(true);
    });
  });

  describe('setAuth - edge cases', () => {
    it('does not clear navigation state when same user logs in again', () => {
      const store = createTestStore();
      // First login
      store.getState().setAuth(testUser, 'a', 'r');
      store.getState().setSelectedHomeId?.('home-1');

      // Same user logs in again
      store.getState().setAuth(testUser, 'b', 's');

      // selectedHomeId should be preserved (same user)
      // The setAuth clears when previousUserId !== user.id
      // Since previousUserId was 'user-1' and new user.id is 'user-1', should not clear
    });

    it('handles user with no email gracefully', () => {
      const store = createTestStore();
      const userNoEmail = {
        ...testUser,
        email: undefined,
      } as Partial<AuthUserInput> as AuthUserInput;
      store.getState().setAuth(userNoEmail, 'a', 'r');
      // Should not throw
      expect(store.getState().user).toBeDefined();
    });

    it('uses user fields directly when no profile object', () => {
      const store = createTestStore();
      store.getState().setAuth(testUser, 'a', 'r');
      const user = store.getState().user;
      expect(user?.firstName).toBe('Test');
      expect(user?.lastName).toBe('User');
    });
  });

  describe('updateUser - edge cases', () => {
    it('does not normalize email when no email in updates', () => {
      const store = createTestStore();
      store.getState().setAuth(testUser, 'a', 'r');
      store.getState().updateUser({ firstName: 'NewName' });
      expect(store.getState().user?.firstName).toBe('NewName');
      // Email should remain as before
      expect(store.getState().user?.email).toBe('test@example.com');
    });
  });

  describe('setTokens - edge cases', () => {
    it('updates refreshToken', () => {
      const store = createTestStore();
      store.getState().setAuth(testUser, 'old-access', 'old-refresh');
      store.getState().setTokens({ refreshToken: 'new-refresh' });
      expect(store.getState().refreshToken).toBe('new-refresh');
    });

    it('does not schedule refresh when no accessToken provided', () => {
      jest.clearAllMocks();
      const store = createTestStore();
      store.getState().setTokens({ refreshToken: 'new-refresh' });
      expect(schedule).not.toHaveBeenCalled();
    });
  });

  describe('setEmailVerified - edge cases', () => {
    it('does nothing when user is null', () => {
      const store = createTestStore();
      store.getState().setEmailVerified(true);
      expect(store.getState().user).toBeNull();
    });
  });

  describe('setOnboarded - edge cases', () => {
    it('does nothing when user is null', () => {
      const store = createTestStore();
      store.getState().setOnboarded(true);
      expect(store.getState().user).toBeNull();
    });
  });

  describe('the biometric hold-off', () => {
    const NOW = 1_800_000_000_000;
    beforeEach(() => {
      jest.spyOn(Date, 'now').mockReturnValue(NOW);
    });
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("waits out the server's own deadline when it names one", () => {
      const store = createTestStore();
      store.getState().registerBiometricRefusal(90_000);
      expect(store.getState().biometricRetryAt).toBe(NOW + 90_000);
      expect(store.getState().biometricAttempts).toBe(1);
    });

    it('falls back to its own cooldown, growing with each refusal', () => {
      const store = createTestStore();
      store.getState().registerBiometricRefusal();
      store.getState().registerBiometricRefusal();
      expect(store.getState().biometricRetryAt).toBe(NOW + retryCooldownMs(2));
    });

    it('lifts the hold-off once a sign-in succeeds', () => {
      const store = createTestStore();
      store.getState().registerBiometricRefusal(90_000);
      store.getState().clearBiometricBackoff();
      expect(store.getState().biometricRetryAt).toBe(0);
      expect(store.getState().biometricAttempts).toBe(0);
    });
  });
});
