/**
 * The person using the app without an account, under a key of its own: the root
 * store's blob goes when its version changes, and no server could send this
 * person again. The replica reads it as it opens, before the store hydrates.
 */
import { storage } from '#store/deviceStorage';
import { DEVICE_PROFILE_KEY } from '#store/persistedKeys';
import { isRecord } from '#utils/isRecord';
import type { DeviceUploadStage, User } from './slices/authSlice';

/**
 * Why a device profile ends: its person signed in and left the data behind,
 * deleted it, or the account they signed in to holds it now.
 */
export type DeviceProfileEnd = 'account' | 'deleted' | 'uploaded';

/** Where the phone's rows stand on their way to an account, should the app close. */
export interface StoredUpload {
  /** The account they go to; a sign-in to another starts again. */
  userId: string;
  account: 'new' | 'existing';
  stage: DeviceUploadStage;
  after: { table: string; id: string; phase: 'create' | 'finish' } | null;
  notAdded: readonly { table: string; id: string; label: string }[];
}

interface StoredDeviceProfile {
  profile: User;
  /** The account signed up on this phone, whose sign-in takes the rows along. */
  signedUp?: string;
  /** Set while the rows go to an account: the phone still owns them. */
  upload?: StoredUpload;
  /** Set while the phone is being emptied: a launch that finds it finishes. */
  leaving?: DeviceProfileEnd;
  /** The version of the units and categories the app ships that its rows hold. */
  reference?: string;
}

const isStored = (value: unknown): value is StoredDeviceProfile =>
  isRecord(value) &&
  isRecord(value.profile) &&
  typeof value.profile.id === 'string';

/**
 * The stored profile; null with none, and in storage's recovery state, which
 * cannot read it.
 */
export function storedDeviceProfile(): StoredDeviceProfile | null {
  if (!storage.isReady()) return null;
  const raw = storage.getString(DEVICE_PROFILE_KEY);
  const stored: unknown = raw ? JSON.parse(raw) : null;
  return isStored(stored) ? stored : null;
}

/** In storage's recovery state, nothing says whether the phone owns its rows. */
export const rowsOwnerUnknown = (): boolean => storage.isRecovery();

const store = (stored: StoredDeviceProfile): void =>
  storage.set(DEVICE_PROFILE_KEY, JSON.stringify(stored));

export function storeDeviceProfile(profile: User): void {
  store({ ...storedDeviceProfile(), profile });
}

/** Marks the profile as on its way out, so a kill half-way is finished later. */
export function markDeviceProfileLeaving(leaving: DeviceProfileEnd): void {
  const stored = storedDeviceProfile();
  if (stored) store({ ...stored, leaving });
}

/** Records where the rows stand on their way to an account. */
export function recordUpload(upload: StoredUpload): void {
  const stored = storedDeviceProfile();
  if (stored) store({ ...stored, upload });
}

/** Records the account this phone signed up, while its email waits. */
export function recordSignUpOnPhone(userId: string): void {
  const stored = storedDeviceProfile();
  if (stored) store({ ...stored, signedUp: userId });
}

/**
 * The upload to `userId` the phone's rows are on, begun at this sign-in or
 * resumed; null when the phone has no rows of its own.
 */
export function uploadTo(userId: string): StoredUpload | null {
  const stored = storedDeviceProfile();
  if (!stored || stored.leaving) return null;
  if (stored.upload?.userId === userId) return stored.upload;
  const account = stored.signedUp === userId ? 'new' : 'existing';
  const upload: StoredUpload = {
    userId,
    account,
    stage: account === 'new' ? 'sending' : 'asking',
    after: null,
    notAdded: [],
  };
  store({ ...stored, upload });
  return upload;
}

export function recordReferenceVersion(reference: string): void {
  const stored = storedDeviceProfile();
  if (stored) store({ ...stored, reference });
}

export function forgetDeviceProfile(): void {
  storage.remove(DEVICE_PROFILE_KEY);
}

/**
 * The rows on this phone are the only copy: no account holds them. Not once
 * their person is leaving, as they are to go.
 */
export const phoneOwnsRows = (): boolean => {
  const stored = storedDeviceProfile();
  return stored !== null && !stored.leaving;
};
