import type {
  ItemCondition,
  StorageState,
} from '#entities/pantryItem/domain/pantryItem';

/** Which of a pantry's stacks a list shows; a filter left unset keeps all. */
export interface PantryItemFilters {
  readonly condition?: ItemCondition | null;
  /**
   * Dated on or before today plus `expirationDays` (7 unless said), the
   * expired with them, and only stacks still held.
   */
  readonly expiringSoon?: boolean | null;
  readonly expirationDays?: number | null;
  /** Stacks of this catalog item. */
  readonly itemId?: string | null;
  readonly lowStock?: boolean | null;
  /** Every word, in any order, in the name or the notes. */
  readonly search?: string | null;
  readonly storageLocationId?: string | null;
  readonly storageState?: StorageState | null;
  /** Stacks carrying every one of these tags. */
  readonly tags?: readonly string[] | null;
  /** The day `expiringSoon` counts from; the device's today unless said. */
  readonly today?: string | null;
}
