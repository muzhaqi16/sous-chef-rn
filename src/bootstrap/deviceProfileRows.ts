import { landDeviceAccount } from '#entities/account/deviceAccount';
import { landReferenceSnapshot } from '#features/catalog/offline/referenceSnapshot';
import { heldReplica } from '#replica/heldReplica';
import { watchReplicaStatus } from '#replica/replicaStatus';
import { phoneOwnsRows, storedDeviceProfile } from '#store/deviceProfile';
import { watchDeviceProfile } from '#store/sessionAccessors';

/**
 * The rows a server would have sent a phone that has none: the person's own
 * row, and the units and categories the app ships, brought up to date when an
 * update changes them.
 */
export function prepareDeviceProfileRows(): void {
  const replica = heldReplica();
  const person = storedDeviceProfile()?.profile;
  if (!replica || !person || !phoneOwnsRows()) return;
  replica.setOwnsRows(true);
  landDeviceAccount(person);
  landReferenceSnapshot();
}

/**
 * Prepares them as the store opens, at launch and on a retry that works, and
 * as a person starts without an account: before anything shows them.
 */
export function prepareRowsOnceOpen(): () => void {
  prepareDeviceProfileRows();
  const stops = [
    watchReplicaStatus(prepareDeviceProfileRows),
    watchDeviceProfile(prepareDeviceProfileRows),
  ];
  return () => stops.forEach(stop => stop());
}
