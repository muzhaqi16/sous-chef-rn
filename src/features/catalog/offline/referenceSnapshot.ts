import { feedRowsOf } from '#apollo/feed/rowFeedParts';
import { heldReplicaWrites } from '#replica/heldReplica';
import {
  recordReferenceVersion,
  storedDeviceProfile,
} from '#store/deviceProfile';
import { REFERENCE_TABLES } from './referenceRowFeed';
// Not named for this file: Metro resolves `.json` before `.ts`.
import snapshot from './shippedReferenceRows.json';

/**
 * The units, categories, currencies and store chains the app ships, for a
 * phone no feed fills: written once, and again when an update brings others.
 * One an update leaves out stays, as a row on the phone may name it. They
 * carry no position, so a sign-in reads the server's over them.
 */
export function landReferenceSnapshot(): void {
  const writes = heldReplicaWrites();
  if (!writes || storedDeviceProfile()?.reference === snapshot.version) return;
  writes.applyServer({ rows: feedRowsOf(REFERENCE_TABLES, snapshot.rows) });
  recordReferenceVersion(snapshot.version);
}
