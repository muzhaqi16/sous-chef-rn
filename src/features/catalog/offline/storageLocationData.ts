import {
  useLocalWrite,
  type WriteSettle,
} from '#apollo/pendingWrites/useLocalWrite';
import { UnreadVersionError } from '#apollo/utils/entityWriteChain';
import {
  settleMutation,
  type SettleOptions,
} from '#apollo/utils/settleMutation';
import { STORAGE_LOCATION_TABLE } from '#entities/home/homeRows.generated';
import type {
  NewStorageLocation,
  StorageLocationChanges,
} from '#entities/storageLocation/domain/storageLocation';
import {
  capacityRow,
  locationFieldsInput,
  type LocalStorageLocation,
} from '#entities/storageLocation/storageLocations';
import { heldRow } from '#replica/useRow';
import { generateEntityId } from '#utils/generateEntityId';
import {
  markStorageLocationAsDefaultWrite,
  updateStorageLocationWrite,
  type LocationFieldsInputs,
} from './localWrites';

/** A new location under an id minted here, its fields under the API's names. */
export const newLocationOf = (
  location: NewStorageLocation,
): LocalStorageLocation => ({
  ...locationFieldsInput(location),
  id: generateEntityId(),
});

/** What a location's row shows of an edit meanwhile, in its own field names. */
export function locationFieldEdits<T extends StorageLocationChanges>(
  changes: T,
) {
  const { capacity, ...fields } = locationFieldsInput(changes);
  return capacity === undefined
    ? fields
    : { ...fields, capacity: capacityRow(capacity) };
}

/** A write on a location the device holds no version of: it fails unsent. */
const unread = (settle: SettleOptions) =>
  settleMutation(
    () => Promise.reject(new UnreadVersionError('StorageLocation')),
    settle,
  );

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
    if (version === undefined) {
      return unread({
        ...settle,
        document: updateStorageLocationWrite.document,
      });
    }
    return update.send(
      { input: { ...locationFieldsInput(changes), id, version } },
      inputs,
    );
  };

  return { updateLocation, updating: update.sending };
}

/** Makes a location its home's default, against the version the device holds. */
export function useMarkStorageLocationAsDefault(settle: WriteSettle) {
  const mark = useLocalWrite(markStorageLocationAsDefaultWrite, settle);

  const markDefault = (id: string, inputs: LocationFieldsInputs) => {
    const version = heldRow(STORAGE_LOCATION_TABLE, id)?.version;
    if (version === undefined) {
      return unread({
        ...settle,
        document: markStorageLocationAsDefaultWrite.document,
      });
    }
    return mark.send({ input: { id, version } }, inputs);
  };

  return { markDefault };
}
