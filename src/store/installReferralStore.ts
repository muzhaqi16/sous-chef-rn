import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { AcquisitionInput } from '#graphql/generated/schemaTypes';
import { storage, zustandStorage } from '#store/deviceStorage';
import { hydrateWhenStarted } from '#store/persistedStores';
import type { DeepLinkAction } from '#store/slices/navigationSlice';

/**
 * Where an install came from, as its store link's campaign tags said: the
 * registration input with every tag stated and the source always named.
 */
export type Acquisition = {
  [Tag in keyof AcquisitionInput]-?: Exclude<AcquisitionInput[Tag], undefined>;
} & { source: string };

/** A join an invite link carried through the store, for when the app shows. */
export interface InstallJoin {
  type: DeepLinkAction['type'];
  code: string;
  landingListId?: string;
}

/**
 * What this INSTALL was referred by. Kept across a session end on purpose: a
 * reinstall is the only new referral a device gets, and the account it is
 * attributed to stays the one that signed up here.
 */
export interface InstallReferralState {
  /** The referrer was settled on this install, whatever it said. */
  checked: boolean;
  /** When this install first asked; until it is answered, each launch asks. */
  firstAskedAt: number | null;
  acquisition: Acquisition | null;
  /** Taken once the app shows, which opens the join. */
  pendingJoin: InstallJoin | null;
  /** The account this install's sign-up created: the one its source labels. */
  attributedUserId: string | null;
  recordReferral: (
    acquisition: Acquisition | null,
    pendingJoin: InstallJoin | null,
  ) => void;
  /**
   * When this install first asked: now, on the launch that opened an empty
   * device store (a fresh install), and that time on every launch after. Null
   * for an install from before this build: an update, with an old referral.
   */
  beginAsking: (now: number) => number | null;
  clearPendingJoin: () => void;
  attributeTo: (userId: string) => void;
}

// persist reports a failed load only to `onRehydrateStorage`; a waiter must
// hear of that too, or it waits for a load that never comes.
let settleHydration: (hydrated: boolean) => void = () => undefined;
const hydration = new Promise<boolean>(resolve => {
  settleHydration = resolve;
});

export const useInstallReferralStore = create<InstallReferralState>()(
  persist(
    (set, get) => ({
      checked: false,
      firstAskedAt: null,
      acquisition: null,
      pendingJoin: null,
      attributedUserId: null,
      recordReferral: (acquisition, pendingJoin) =>
        set({ checked: true, acquisition, pendingJoin }),
      beginAsking: now => {
        const { firstAskedAt } = get();
        if (firstAskedAt !== null || !storage.openedWithEmptyStore()) {
          return firstAskedAt;
        }
        set({ firstAskedAt: now });
        return now;
      },
      clearPendingJoin: () => set({ pendingJoin: null }),
      attributeTo: userId =>
        set(state =>
          state.attributedUserId === null ? { attributedUserId: userId } : {},
        ),
    }),
    {
      name: 'sous-chef-install-referral',
      storage: createJSONStorage(() => zustandStorage),
      skipHydration: true,
      version: 1,
      partialize: state => ({
        checked: state.checked,
        firstAskedAt: state.firstAskedAt,
        acquisition: state.acquisition,
        pendingJoin: state.pendingJoin,
        attributedUserId: state.attributedUserId,
      }),
      onRehydrateStorage: () => (_state, error) => {
        settleHydration(error === undefined);
      },
    },
  ),
);

/** Settles once the stored referral has loaded: false when it could not be read. */
export const installReferralHydrated = (): Promise<boolean> =>
  useInstallReferralStore.persist.hasHydrated()
    ? Promise.resolve(true)
    : hydration;

hydrateWhenStarted(useInstallReferralStore);
