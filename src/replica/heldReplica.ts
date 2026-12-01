import type { RowStore } from './rowStore';
import type { RowWrites } from './rowWrites';

// The open replica, apart from what opens it: a read of rows needs only this,
// and what opens it reaches the write registry, which reaches every feature.

let held: { store: RowStore; writes: RowWrites } | null = null;

/**
 * The replica, opened at launch where the build holds scopes as rows; null
 * where they live in Apollo's cache. It holds for the whole process.
 */
export const heldReplica = (): RowStore | null => held?.store ?? null;

/** The engine showing the scopes' writes, once the replica has opened. */
export const heldReplicaWrites = (): RowWrites | null => held?.writes ?? null;

/** The replica `localReplica` opened, or null once its process ends. */
export function holdReplica(
  next: { store: RowStore; writes: RowWrites } | null,
): void {
  held = next;
}
