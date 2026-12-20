/**
 * The person using the app without an account, under a key of its own: the root
 * store's blob goes when its version changes, and no server could send this
 * person again. The replica reads it as it opens, before the store hydrates.
 */
import { storage } from '#store/deviceStorage';
import { DEVICE_PROFILE_KEY } from '#store/persistedKeys';
import { isRecord } from '#utils/isRecord';
import type { User } from './slices/authSlice';

/** Why a device profile ends: its person signed in, or deleted their data. */
export type DeviceProfileEnd = 'account' | 'deleted';

interface StoredDeviceProfile {
  profile: User;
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
