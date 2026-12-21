import { rereadAccountRow } from '#entities/account/accountRow';
import { requireApolloClient } from '#apollo/clientRegistry';
import { queueManager } from '#apollo/offlineQueue/queueManager';
import {
  runDeviceUpload,
  uploadNotAdded,
} from '#apollo/deviceUpload/runDeviceUpload';
import type { UploadProgress } from '#apollo/deviceUpload/uploadDeviceRows';
import { heldReplica } from '#replica/heldReplica';
import { reopenReplica, resetReplica } from '#replica/localReplica';
import { applyRegionCurrencyDefault } from '#services/auth/regionCurrencyDefault';
import { confirmDeletePhoneData } from '#services/destructiveConfirm';
import { Telemetry } from '#services/telemetry';
import {
  forgetDeviceProfile,
  leaveUpload,
  markDeviceProfileLeaving,
  phonePerson,
  recordUpload,
  rowsOwnerUnknown,
  storedDeviceProfile,
  uploadTo,
  type DeviceProfileEnd,
} from '#store/deviceProfile';
import { enterAppStage } from '#store/navigationAccessors';
import { resolveNavTarget } from '#store/resolveNavTarget';
import {
  currentViewer,
  emptySession,
  setDeviceProfile,
  setDeviceUpload,
  signedInUser,
  updateSignedInUser,
} from '#store/sessionAccessors';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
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
  enterAppStage(
    resolveNavTarget({
      user: currentViewer(),
      verificationSkipped: false,
      withoutAccount: true,
      uploading: false,
    }),
  );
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

/**
 * Goes on without an account from an upload left part-way. What the account
 * took stays there; the phone keeps it all, and sends it as a copy next time.
 */
export function takeBackPhoneData(): void {
  leaveUpload();
  setDeviceProfile(phonePerson());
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

/**
 * The account signed in to holds what it is to hold of the phone's rows: they
 * go, and the account's feed reads its own copy in their place, in this
 * session.
 */
const handOverRows = async (): Promise<void> => {
  heldReplica()?.setOwnsRows(false);
  resetSessionScopedStores();
  forgetDeviceProfile();
  const userId = signedInUser()?.id;
  // What an earlier session of this account left waiting had no rows to show in.
  if (userId) queueManager.onUserChange(userId);
  const account = await rereadAccountRow(requireApolloClient());
  // A launch that finishes this has no upload left to say what the account took.
  if (account?.isOnboarded) updateSignedInUser({ isOnboarded: true });
  if (account) void applyRegionCurrencyDefault(account);
  setDeviceUpload(null);
  enterAppStage(
    resolveNavTarget({
      user: signedInUser(),
      verificationSkipped: false,
      withoutAccount: false,
      uploading: false,
    }),
  );
};

let handingOver: Promise<void> | null = null;

const handOverOnce = (): Promise<void> => {
  handingOver ??= handOverRows().finally(() => {
    handingOver = null;
  });
  return handingOver;
};

/** Ends use without an account once the person is signed in to an account. */
async function leaveToAccount(end: DeviceProfileEnd): Promise<void> {
  const stored = storedDeviceProfile();
  if (!stored) return;
  if (!stored.leaving) {
    const refused = uploadNotAdded().filter(row => !row.isPartial).length;
    const sent = stored.upload?.added ?? 0;
    markDeviceProfileLeaving(end);
    Telemetry.trackEvent(
      'device_profile_left',
      end === 'uploaded' ? { to: end, sent, refused } : { to: end },
    );
  }
  await handOverOnce();
}

/**
 * The phone's rows at a sign-in: they go to a new account at once, and an
 * existing one asks first. False when the phone has none of its own.
 */
export function beginDeviceUpload(userId: string): boolean {
  const upload = uploadTo(userId);
  if (!upload) return false;
  setDeviceUpload({ account: upload.account, stage: upload.stage });
  return true;
}

const moveUploadTo = (stage: 'sending' | 'sent'): void => {
  const userId = signedInUser()?.id;
  const upload = userId ? uploadTo(userId) : null;
  if (!upload) return;
  recordUpload({ ...upload, stage });
  setDeviceUpload({ account: upload.account, stage });
};

/** The person adds the phone's data to the existing account they signed in to. */
export function addPhoneData(): void {
  moveUploadTo('sending');
}

/** Deletes the phone's data, left out of the account signed in to. */
export function leavePhoneData(): Promise<void> {
  return leaveToAccount('account');
}

let reportProgress: (progress: UploadProgress) => void = () => {};

const send = async (): Promise<void> => {
  const stored = storedDeviceProfile();
  // A store that failed to open holds rows still to send, so each try opens it again.
  if (!heldReplica()) reopenReplica();
  const notAdded = await runDeviceUpload(progress => reportProgress(progress));
  // Refused, the account's own row says it, read as the phone's go.
  const isAccountWhole = !notAdded.some(({ table }) => table === 'account');
  if (
    stored?.upload?.account === 'new' &&
    stored.profile.isOnboarded &&
    isAccountWhole
  ) {
    updateSignedInUser({ isOnboarded: true });
  }
  moveUploadTo('sent');
};

let sending: { uploadId: string | undefined; done: Promise<void> } | null =
  null;

/**
 * Sends the phone's rows from where they stopped, then shows what wasn't
 * added; the phone keeps them until the person has seen that. A second call
 * joins the upload's run under way, its progress reported to the latest caller.
 */
export function sendPhoneData(
  onProgress: (progress: UploadProgress) => void,
): Promise<void> {
  reportProgress = onProgress;
  const uploadId = storedDeviceProfile()?.upload?.id;
  if (sending?.uploadId === uploadId && sending) return sending.done;
  const run = {
    uploadId,
    done: send().finally(() => {
      if (sending === run) sending = null;
    }),
  };
  sending = run;
  return run.done;
}

/** What the account didn't take, for the person to see before the phone's copy goes. */
export const phoneDataNotAdded = uploadNotAdded;

/** The person has seen how the upload ended: the account's copy replaces the phone's. */
export function finishDeviceUpload(): Promise<void> {
  return leaveToAccount('uploaded');
}

/**
 * Finishes, at launch, what a killed app had begun: emptying the phone, or,
 * signed in, handing its rows over to the account.
 */
export async function finishLeavingDeviceProfile(): Promise<void> {
  if (!storedDeviceProfile()?.leaving) return;
  await (signedInUser() ? handOverOnce() : emptyPhoneOnce());
}
