import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { zustandStorage } from '#store/deviceStorage';
import { hydrateWhenStarted } from '#store/persistedStores';
import type { DeepLinkAction } from '#store/slices/navigationSlice';

/** Where an install came from, as its store link's campaign tags said. */
export interface Acquisition {
  source: string;
  medium: string | null;
  campaign: string | null;
}

/** A join an invite link carried through the store, for the first sign-in. */
export interface InstallJoin {
  type: DeepLinkAction['type'];
  code: string;
}

/**
 * What this INSTALL was referred by. Kept across a session end on purpose: it
 * names no account, and a reinstall is the only new referral a device gets.
 */
export interface InstallReferralState {
  /** The referrer was read on this install, whatever it said. */
  checked: boolean;
  acquisition: Acquisition | null;
  /** Taken by the first signed-in launch, which opens the join. */
  pendingJoin: InstallJoin | null;
  recordReferral: (
    acquisition: Acquisition | null,
    pendingJoin: InstallJoin | null,
  ) => void;
  clearPendingJoin: () => void;
}

export const useInstallReferralStore = create<InstallReferralState>()(
  persist(
    set => ({
      checked: false,
      acquisition: null,
      pendingJoin: null,
      recordReferral: (acquisition, pendingJoin) =>
        set({ checked: true, acquisition, pendingJoin }),
      clearPendingJoin: () => set({ pendingJoin: null }),
    }),
    {
      name: 'sous-chef-install-referral',
      storage: createJSONStorage(() => zustandStorage),
      skipHydration: true,
      version: 1,
      partialize: state => ({
        checked: state.checked,
        acquisition: state.acquisition,
        pendingJoin: state.pendingJoin,
      }),
    },
  ),
);

hydrateWhenStarted(useInstallReferralStore);
