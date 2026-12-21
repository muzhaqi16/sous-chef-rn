import { FEATURE_DEVICE_UPLOADS } from '#features/registry.data';
import type { SqlRow } from '#platform/ports';
import { heldReplica } from '#replica/heldReplica';
import { storedRows } from '#replica/rowTables';
import {
  recordUpload,
  storedDeviceProfile,
  uploadTo,
} from '#store/deviceProfile';
import { isApiOutOfReach, watchApiReturns } from '#store/networkAccessors';
import { signedInUser } from '#store/sessionAccessors';
import { sleep } from '#utils/backoff';
import { copiesFor } from './rowCopies';
import {
  uploadDeviceRows,
  type NotAdded,
  type UploadProgress,
} from './uploadDeviceRows';

/** Resolves once the API can be asked: false at once when it can. */
const untilInReach = (): Promise<boolean> =>
  new Promise(resolve => {
    if (!isApiOutOfReach()) {
      resolve(false);
      return;
    }
    const stop = watchApiReturns(() => {
      stop();
      resolve(true);
    });
  });

/** The rows the phone holds of the tables an upload sends. */
const rowsToSend = (): SqlRow[] => {
  const store = heldReplica();
  if (!store) return [];
  return Object.values(FEATURE_DEVICE_UPLOADS).flatMap(upload =>
    upload.kind === 'sent' ? storedRows(store, upload.table) : [],
  );
};

/**
 * Sends the phone's rows to the signed-in account, from where an earlier run
 * for it stopped. Resolves with what the account didn't take.
 */
export function runDeviceUpload(
  onProgress: (progress: UploadProgress) => void,
): Promise<readonly NotAdded[]> {
  const userId = signedInUser()?.id;
  const upload = userId ? uploadTo(userId) : null;
  if (!userId || !upload) {
    throw new Error(
      'An upload goes from a phone that owns its rows to an account',
    );
  }
  const copy = upload.asCopy ? copiesFor(upload.id, rowsToSend()) : null;
  return uploadDeviceRows({
    uploads: FEATURE_DEVICE_UPLOADS,
    account: upload.account,
    rowsOf: table => {
      const store = heldReplica();
      const rows = store ? storedRows(store, table) : [];
      return copy ? rows.map(row => copy(table, row)) : rows;
    },
    position: { after: upload.after, notAdded: upload.notAdded },
    savePosition: position => recordUpload({ ...upload, ...position }),
    onProgress,
    untilInReach,
    wait: sleep,
    isCurrent: () =>
      signedInUser()?.id === userId &&
      storedDeviceProfile()?.upload?.id === upload.id,
  });
}

/** How many rows the phone holds of the tables an upload sends. */
export const phoneRowCount = (): number => rowsToSend().length;
