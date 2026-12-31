import type { StorageState } from '#entities/pantryItem/domain/pantryItem';

/** What kind of place a storage location is. */
export type StorageType =
  | 'BASEMENT'
  | 'BOAT_STORAGE'
  | 'CABINET'
  | 'CLOSET'
  | 'COUNTER'
  | 'CUSTOM'
  | 'DRAWER'
  | 'FREEZER'
  | 'GARAGE'
  | 'OUTDOOR'
  | 'PANTRY_SHELF'
  | 'REFRIGERATOR'
  | 'RV_STORAGE';

/** Every kind of place, in the order a picker offers them. */
export const STORAGE_TYPES: readonly StorageType[] = [
  'REFRIGERATOR',
  'FREEZER',
  'PANTRY_SHELF',
  'CABINET',
  'DRAWER',
  'COUNTER',
  'BASEMENT',
  'GARAGE',
  'CLOSET',
  'OUTDOOR',
  'BOAT_STORAGE',
  'RV_STORAGE',
  'CUSTOM',
];

/** A home's storage location, as the app reads it. */
export interface StorageLocation {
  readonly id: string;
  readonly homeId: string;
  readonly name: string;
  readonly type: StorageType;
  readonly isDefault: boolean;
  readonly storageState: StorageState | null;
  readonly description: string | null;
  readonly color: string | null;
  readonly capacity: number | null;
  readonly capacityUnitText: string | null;
  readonly isClimateControlled: boolean;
  readonly sortOrder: number;
  /** The location it sits in, if any. */
  readonly parentLocation: { readonly id: string } | null;
  /** Its parent's name, as the parent's row holds it. */
  readonly parentName: string | null;
  /** The stacks in it with something left, in any of the home's pantries. */
  readonly itemCount: number;
  /** The stacks kept in it that have run out. */
  readonly runOutCount: number;
}

/**
 * The state food takes when it is put there; null leaves it as chosen, since
 * `NONE` is "not applicable".
 */
export const storageStateSetBy = (
  location: { readonly storageState?: StorageState | null } | null,
): StorageState | null =>
  location?.storageState && location.storageState !== 'NONE'
    ? location.storageState
    : null;

/** A capacity and its unit change together: an edit states both or neither. */
type CapacityChange =
  | { readonly capacity?: undefined; readonly capacityUnitText?: undefined }
  | {
      readonly capacity: number | null;
      readonly capacityUnitText: string | null;
    };

/** What an edit of a location changes; a field left out stays as it is. */
export type StorageLocationChanges = CapacityChange & {
  readonly name?: string;
  readonly type?: StorageType;
  readonly parentLocationId?: string | null;
  readonly description?: string | null;
  readonly storageState?: StorageState | null;
  readonly color?: string | null;
  readonly isClimateControlled?: boolean | null;
  readonly isDefault?: boolean | null;
};

/** What a person states of a location they add. */
export type NewStorageLocation = StorageLocationChanges & {
  readonly name: string;
  readonly type: StorageType;
};
