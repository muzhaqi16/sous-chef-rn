import { createTestStore } from '#/test-utils/createTestStore';
import { defaultUserPreferences } from '../preferencesSlice';

describe('preferencesSlice', () => {
  describe('user preferences', () => {
    it('returns default preferences for unknown user', () => {
      const store = createTestStore();
      expect(store.getState().getUserPreferences('user-1')).toEqual(
        defaultUserPreferences,
      );
    });

    it('sets user preferences', () => {
      const store = createTestStore();
      store.getState().setUserPreference('user-1', { accountSetupOwed: true });
      expect(store.getState().getUserPreferences('user-1')).toEqual({
        ...defaultUserPreferences,
        accountSetupOwed: true,
      });
    });

    it('merges user preferences', () => {
      const store = createTestStore();
      store.getState().setUserPreference('user-1', { accountSetupOwed: true });
      // Re-set with same key to test merge
      store.getState().setUserPreference('user-1', { accountSetupOwed: false });
      expect(
        store.getState().getUserPreferences('user-1').accountSetupOwed,
      ).toBe(false);
    });
  });
});
