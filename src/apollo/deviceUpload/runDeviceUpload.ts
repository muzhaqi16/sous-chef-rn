import { ACCOUNT_TABLE } from '#entities/account/accountRows.generated';
import { FEATURE_DEVICE_UPLOADS } from '#features/registry.data';
import type { SqlRow } from '#platform/ports';
import { heldReplica } from '#replica/heldReplica';
import { storedRows } from '#replica/rowTables';
import {
  recordUpload,
  storedDeviceProfile,
  uploadTo,
  type StoredUpload,
} from '#store/deviceProfile';
import { isApiOutOfReach, watchApiReturns } from '#store/networkAccessors';
import { signedInUser } from '#store/sessionAccessors';
import { isSessionEnding } from '#store/sessionEnding';
import { sleep } from '#utils/backoff';
import { isTableOf, type UploadedKind } from './deviceUploads';
import { copiesFor } from './rowCopies';
import {
  uploadDeviceRows,
  type NotAdded,
  type UploadPosition,
  type UploadProgress,
  type UploadRun,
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
 * The rows of a table the phone made: a sign-in lands its account's own row
 * beside the phone's person, and it is no part of what another account takes.
 * A store that isn't open has rows no one has read, so it never reads as none.
 */
const phoneRowsOf: UploadRun['rowsOf'] = table => {
  const store = heldReplica();
  if (!store) throw new Error('The phone’s rows are not open to send');
  const rows = storedRows(store, table);
  if (table.name !== ACCOUNT_TABLE.name) return rows;
  const personId = storedDeviceProfile()?.profile.id;
  return rows.filter(({ id }) => id === personId);
};

/** The rows the phone made of the tables an upload sends. */
const rowsToSend = (): SqlRow[] =>
  Object.values(FEATURE_DEVICE_UPLOADS).flatMap(upload =>
    upload.kind === 'sent' ? phoneRowsOf(upload.table) : [],
  );

/** The stored position, in the tables this build has. */
const positionOf = ({
  after,
  added = 0,
  notAdded,
}: StoredUpload): UploadPosition => ({
  added,
  after:
    after && isTableOf(FEATURE_DEVICE_UPLOADS, after.table)
      ? { ...after, table: after.table }
      : null,
  notAdded: notAdded.flatMap(({ table, ...row }) =>
    isTableOf(FEATURE_DEVICE_UPLOADS, table) ? [{ ...row, table }] : [],
  ),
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
  const copy = upload.asCopy ? copiesFor(upload.id, rowsToSend()) : null;
  return uploadDeviceRows({
    uploads: FEATURE_DEVICE_UPLOADS,
    account: upload.account,
    rowsOf: table => {
      const rows = phoneRowsOf(table);
      return copy ? rows.map(row => copy(table, row)) : rows;
    },
    position: positionOf(upload),
    savePosition: position => recordUpload({ ...upload, ...position }),
    onProgress,
    untilInReach,
    wait: sleep,
    // A session on its way out refuses a send that says nothing of its row.
    isCurrent: () =>
      !isSessionEnding() &&
      signedInUser()?.id === userId &&
      storedDeviceProfile()?.upload?.id === upload.id,
  });
}

/** What wasn't added, as the person is told of it. */
export interface NotAddedRow {
  key: string;
  kindKey: UploadedKind;
  label: string;
  /** It is in the account, without some of its details. */
  isPartial: boolean;
}

/** What the account of the upload under way didn't take. */
export const uploadNotAdded = (): readonly NotAddedRow[] => {
  const upload = storedDeviceProfile()?.upload;
  if (!upload) return [];
  return positionOf(upload).notAdded.flatMap(({ table, id, label, part }) => {
    const sent = FEATURE_DEVICE_UPLOADS[table];
    if (sent.kind !== 'sent') return [];
    return [
      {
        key: `${table}:${id}`,
        kindKey: sent.kindKey,
        label,
        isPartial: part === 'details',
      },
    ];
  });
};
