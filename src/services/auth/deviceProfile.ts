import { heldReplica } from '#replica/heldReplica';
import { resetReplica } from '#replica/localReplica';
import { confirmDeletePhoneData } from '#services/destructiveConfirm';
import { Telemetry } from '#services/telemetry';
import {
  forgetDeviceProfile,
  markDeviceProfileLeaving,
  rowsOwnerUnknown,
  storedDeviceProfile,
  type DeviceProfileEnd,
} from '#store/deviceProfile';
import { enterAppStage } from '#store/navigationAccessors';
import {
  currentViewer,
  emptySession,
  setDeviceProfile,
} from '#store/sessionAccessors';
import { whileSessionEnds } from '#store/sessionEnding';
import { runSessionTeardown } from '#store/sessionTeardown';
import { generateEntityId } from '#utils/generateEntityId';

/**
 * Whether what a person adds with no account would still be here tomorrow: not
 * in storage's recovery state, nor over rows that failed to open or are held
 * in memory.
 */
export const phoneKeepsData = (): boolean => {
  const opened = heldReplica();
  return !rowsOwnerUnknown() && !!opened && opened.opening !== 'memory';
};

/** Opens the app for the person using it without an account. */
export function openWithoutAccount(): void {
  enterAppStage(currentViewer()?.isOnboarded ? 'main_app' : 'onboarding');
}

let emptying: Promise<void> | null = null;

/**
 * Empties the phone of its person's data, then forgets them. A kill half-way
 * leaves the mark that the next launch finishes from, so no rows are left
 * without an owner, nor an owner without rows.
 */
const emptyPhone = async (): Promise<void> => {
  heldReplica()?.setOwnsRows(false);
  setDeviceProfile(null);
  await whileSessionEnds(async () => {
    await runSessionTeardown();
    await emptySession();
  });
  // A file that could not be opened went with the rest: a new one takes its place.
  if (!heldReplica()) resetReplica();
  forgetDeviceProfile();
};

const emptyPhoneOnce = (): Promise<void> => {
  emptying ??= emptyPhone().finally(() => {
    emptying = null;
  });
  return emptying;
};

/** Starts using the app without an account: a person only this phone knows. */
export async function startWithoutAccount(): Promise<void> {
  await emptying;
  setDeviceProfile({
    id: generateEntityId(),
    email: null,
    isEmailVerified: null,
    isOnboarded: false,
    createdAt: new Date().toISOString(),
  });
  Telemetry.trackEvent('device_profile_started');
  openWithoutAccount();
}

/** Ends using the app without an account, with everything kept for it. */
export async function leaveDeviceProfile(end: DeviceProfileEnd): Promise<void> {
  const stored = storedDeviceProfile();
  if (!stored) return;
  if (!stored.leaving) {
    markDeviceProfileLeaving(end);
    Telemetry.trackEvent('device_profile_left', { to: end });
  }
  await emptyPhoneOnce();
}

/** Asks first, then deletes what is only on this phone, back to the welcome screen. */
export function deletePhoneData(): void {
  confirmDeletePhoneData(() => {
    void leaveDeviceProfile('deleted');
  });
}

/** Finishes, at launch, what a killed app had begun to empty. */
export async function finishLeavingDeviceProfile(): Promise<void> {
  if (storedDeviceProfile()?.leaving) await emptyPhoneOnce();
}
