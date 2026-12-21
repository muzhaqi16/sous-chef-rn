/**
 * The person using the app without an account, under a key of its own: the root
 * store's blob goes when its version changes, and no server could send this
 * person again. The replica reads it as it opens, before the store hydrates.
 */
import { errorService } from '#services/errorService';
import { storage } from '#store/deviceStorage';
import { DEVICE_PROFILE_KEY } from '#store/persistedKeys';
import { generateEntityId } from '#utils/generateEntityId';
import { isRecord } from '#utils/isRecord';
import type { DeviceUploadStage, User } from './slices/authSlice';

/**
 * Why a device profile ends: its person signed in and left the data behind,
 * deleted it, or the account they signed in to holds it now.
 */
export type DeviceProfileEnd = 'account' | 'deleted' | 'uploaded';

/** Where the phone's rows stand on their way to an account, should the app close. */
export interface StoredUpload {
  id: string;
  /** The account they go to; a sign-in to another starts again. */
  userId: string;
  /** The rows go under new ids: an account may hold some under their own. */
  asCopy: boolean;
  account: 'new' | 'existing';
  stage: DeviceUploadStage;
  after: { table: string; id: string; phase: 'create' | 'finish' } | null;
  /** How many rows the account took; none before the first. */
  added?: number;
  /** What the account didn't take: a row, or only some of its details. */
  notAdded: readonly {
    table: string;
    id: string;
    label: string;
    part?: 'details';
  }[];
}

interface StoredDeviceProfile {
  profile: User;
  /** The account signed up on this phone, whose sign-in takes the rows along. */
  signedUp?: string;
  /** Set while the rows go to an account: the phone still owns them. */
  upload?: StoredUpload;
  /** Set once an upload was left part-way: an account may hold some rows' ids. */
  idsTaken?: true;
  /** Set while the phone is being emptied: a launch that finds it finishes. */
  leaving?: DeviceProfileEnd;
  /** The version of the units and categories the app ships that its rows hold. */
  reference?: string;
}

const isStored = (value: unknown): value is StoredDeviceProfile =>
  isRecord(value) &&
  isRecord(value.profile) &&
  typeof value.profile.id === 'string';

const store = (stored: StoredDeviceProfile): void =>
  storage.set(DEVICE_PROFILE_KEY, JSON.stringify(stored));

const parsed = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

/**
 * The profile to go on with when the stored one can't be read: the phone still
 * owns its rows, so none are dropped, and they keep their person where the text
 * still names them. An account may hold some, so they go to one as copies.
 */
function startedOver(raw: string): StoredDeviceProfile {
  const [, id = generateEntityId()] =
    /"profile":\{"id":"([^"]+)"/.exec(raw) ?? [];
  const stored: StoredDeviceProfile = {
    profile: { id, email: null, isEmailVerified: null, isOnboarded: true },
    idsTaken: true,
  };
  store(stored);
  errorService.reportError(new Error('The device profile was unreadable'), {
    operation: 'storedDeviceProfile',
  });
  return stored;
}

/**
 * The stored profile; null with none, and in storage's recovery state, which
 * cannot read it.
 */
export function storedDeviceProfile(): StoredDeviceProfile | null {
  if (!storage.isReady()) return null;
  const raw = storage.getString(DEVICE_PROFILE_KEY);
  if (!raw) return null;
  const stored = parsed(raw);
  return isStored(stored) ? stored : startedOver(raw);
}

/** In storage's recovery state, nothing says whether the phone owns its rows. */
export const rowsOwnerUnknown = (): boolean => storage.isRecovery();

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

/** Whether the rows have started for an account that hasn't taken them over yet. */
const isUnderWay = (upload: StoredUpload | undefined): boolean =>
  upload !== undefined && upload.stage !== 'asking';

/**
 * `stored` with its upload left where it stands. An account that answered a
 * step holds part of the phone's data, so it is asked before it takes more.
 */
function leftPartWay({
  upload,
  signedUp,
  ...stored
}: StoredDeviceProfile): StoredDeviceProfile {
  const holdsPart = upload?.after != null && upload.userId === signedUp;
  return {
    ...stored,
    ...(signedUp !== undefined && !holdsPart && { signedUp }),
    ...(isUnderWay(upload) && { idsTaken: true }),
  };
}

/**
 * The upload to `userId` the phone's rows are on, begun at this sign-in or
 * resumed; null when the phone has no rows of its own.
 */
export function uploadTo(userId: string): StoredUpload | null {
  const held = storedDeviceProfile();
  if (!held || held.leaving) return null;
  if (held.upload?.userId === userId) return held.upload;
  const stored = leftPartWay(held);
  const account = stored.signedUp === userId ? 'new' : 'existing';
  const upload: StoredUpload = {
    id: generateEntityId(),
    userId,
    asCopy: stored.idsTaken === true,
    account,
    stage: account === 'new' ? 'sending' : 'asking',
    after: null,
    notAdded: [],
  };
  store({ ...stored, upload });
  return upload;
}

/**
 * The person whose data is on the phone, free to change it; null with none,
 * and while an upload is under way, whose position holds only for rows no one
 * changes.
 */
export function phonePerson(): User | null {
  const stored = storedDeviceProfile();
  if (!stored || stored.leaving || isUnderWay(stored.upload)) return null;
  return stored.profile;
}

/** Whether an upload waits for its account's next sign-in to go on. */
export const hasUploadUnderWay = (): boolean => {
  const stored = storedDeviceProfile();
  return stored !== null && !stored.leaving && isUnderWay(stored.upload);
};

/** Leaves the upload where it stands: the phone's person may change the rows again. */
export function leaveUpload(): void {
  const stored = storedDeviceProfile();
  if (stored) store(leftPartWay(stored));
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
