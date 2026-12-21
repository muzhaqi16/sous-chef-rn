import { FEATURE_DEVICE_UPLOADS } from '#features/registry.data';
import { heldReplica } from '#replica/heldReplica';
import { storedRows } from '#replica/rowTables';
import { recordUpload, uploadTo } from '#store/deviceProfile';
import { isApiOutOfReach, watchApiReturns } from '#store/networkAccessors';
import { signedInUser } from '#store/sessionAccessors';
import { sleep } from '#utils/backoff';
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
  return uploadDeviceRows({
    uploads: FEATURE_DEVICE_UPLOADS,
    account: upload.account,
    rowsOf: table => {
      const store = heldReplica();
      return store ? storedRows(store, table) : [];
    },
    position: { after: upload.after, notAdded: upload.notAdded },
    savePosition: position => recordUpload({ ...upload, ...position }),
    onProgress,
    untilInReach,
    wait: sleep,
    isCurrent: () => signedInUser()?.id === userId,
  });
}

/** How many rows the phone holds of the tables an upload sends. */
export function phoneRowCount(): number {
  const store = heldReplica();
  if (!store) return 0;
  return Object.values(FEATURE_DEVICE_UPLOADS).reduce(
    (count, upload) =>
      upload.kind === 'sent'
        ? count + storedRows(store, upload.table).length
        : count,
    0,
  );
}
