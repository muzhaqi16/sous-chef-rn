import type { Acquisition, InstallJoin } from '#domain/acquisition';
import { useInstallReferralStore } from './installReferralStore';

// The install's referral OUTSIDE React, by name. Read while rendering, one
// never re-renders when its value changes: a component reads the store's hook.
// Each reads when called, never as a module loads.

/** Where the install came from; null until Play answered, or if it named none. */
export const installAcquisition = (): Acquisition | null =>
  useInstallReferralStore.getState().acquisition;

/** The account the install's sign-up created; null before one did. */
export const attributedUserId = (): string | null =>
  useInstallReferralStore.getState().attributedUserId;

/** The install's referrer was settled, whatever it said. */
export const isReferralChecked = (): boolean =>
  useInstallReferralStore.getState().checked;

/** When this install first asked; null for an install from before this build. */
export const beginAsking = (now: number): number | null =>
  useInstallReferralStore.getState().beginAsking(now);

/** Settles the referrer: where the install came from and the join it carried. */
export const recordReferral = (
  acquisition: Acquisition | null,
  join: InstallJoin | null,
): void => {
  useInstallReferralStore.getState().recordReferral(acquisition, join);
};

/** The install's sign-up created this account; a later one changes nothing. */
export const attributeInstallTo = (userId: string): void => {
  useInstallReferralStore.getState().attributeTo(userId);
};

/** The install's join opened, or a link tapped since replaced it. */
export const forgetInstallJoin = (): void => {
  useInstallReferralStore.getState().clearPendingJoin();
};
