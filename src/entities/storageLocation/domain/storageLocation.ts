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
