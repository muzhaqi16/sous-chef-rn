import {
  useLocalWrite,
  type WriteSettle,
} from '#apollo/pendingWrites/useLocalWrite';
import { STORAGE_LOCATION_TABLE } from '#entities/home/homeRows.generated';
import type { StorageLocationChanges } from '#entities/storageLocation/domain/storageLocation';
import { heldRow } from '#replica/useRow';
import {
  updateStorageLocationWrite,
  type LocationFieldsInputs,
} from './localWrites';

/** A location's edit, sent against the version the device holds of it. */
export function useUpdateStorageLocation(settle: WriteSettle) {
  const update = useLocalWrite(updateStorageLocationWrite, settle);

  const updateLocation = (
    id: string,
    changes: StorageLocationChanges,
    inputs: LocationFieldsInputs,
  ) => {
    // The lock: an edit that crossed another answers VERSION_CONFLICT.
    const version = heldRow(STORAGE_LOCATION_TABLE, id)?.version;
    return update.send(
      { input: { ...changes, id, ...(version !== undefined && { version }) } },
      inputs,
    );
  };

  return { updateLocation, updating: update.sending };
}
