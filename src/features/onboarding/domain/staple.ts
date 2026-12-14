import type { StorageState } from '#entities/pantryItem/domain/pantryItem';

/** A catalog food the kitchen step offers to stock the pantry with. */
export interface Staple {
  readonly id: string;
  readonly name: string;
  readonly imageUrl: string | null;
  /** Where the food is usually kept. */
  readonly storageState: StorageState;
}
