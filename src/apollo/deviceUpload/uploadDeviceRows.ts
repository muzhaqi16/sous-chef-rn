import {
  calculateRetryDelay,
  classifyError,
  refusedBatchRowCode,
  transientBatchRowCode,
} from '#apollo/offlineQueue/queueErrorPolicy';
import { sha256 } from 'js-sha256';
import { asDisposition } from '#apollo/utils/graphqlErrors';
import {
  extractMutationPayload,
  isErrorTypename,
} from '#apollo/utils/mutationPayload';
import { ErrorCode, ErrorDisposition } from '#graphql/generated/schemaTypes';
import type { SqlRow } from '#platform/ports';
import { decodeRow, type RowTable } from '#replica/rowTables';
import type { PhoneMadeTable } from '#replica/tableShapes.generated';
import {
  isTableOf,
  type AllDeviceUploads,
  type RowSends,
  type TableUpload,
  type UploadAccount,
  type UploadAnswer,
  type UploadContext,
  type UploadedRowRef,
  type UploadSend,
} from './deviceUploads';

/** A row the account didn't take, named as the person knows it. */
export interface NotAdded extends UploadedRowRef {
  label: string;
  /** Set when the account holds the row, without some of its details. */
  part?: 'details';
}

/** A row's create, or its finish once every table is sent. */
export interface UploadStep extends UploadedRowRef {
  phase: 'create' | 'finish';
}

/** Where an upload stands: the last step answered, and what the account took and didn't. */
export interface UploadPosition {
  after: UploadStep | null;
  /** How many rows the account took, some without all their details. */
  added: number;
  notAdded: readonly NotAdded[];
}

/** Offline, it goes on once there is a connection; stuck, one row keeps failing. */
export type UploadState = 'sending' | 'offline' | 'stuck';

export interface UploadProgress {
  answered: number;
  total: number;
  state: UploadState;
}

export interface UploadRun {
  uploads: AllDeviceUploads;
  account: UploadAccount;
  /** Every row `table` holds, as stored. */
  rowsOf(table: RowTable<unknown, unknown>): readonly SqlRow[];
  position: UploadPosition | null;
  savePosition(position: UploadPosition): void;
  onProgress(progress: UploadProgress): void;
  /** Resolves once the API can be asked again: true when it had to wait. */
  untilInReach(): Promise<boolean>;
  wait(ms: number): Promise<void>;
  /** The upload and the session it runs for are still the live ones. */
  isCurrent(): boolean;
}

/** The session the upload ran for ended: the rest waits for its next sign-in. */
export class UploadStoppedError extends Error {
  constructor() {
    super('The upload stopped: its session ended');
    this.name = 'UploadStoppedError';
  }
}

/** The first wait before a failed send goes again; it doubles each time. */
export const UPLOAD_RETRY_BASE_MS = 1_000;

/** The failed tries in a row of one send that show an upload as stuck. */
export const TRIES_UNTIL_STUCK = 3;

type Verdict =
  | { kind: 'sent' }
  | { kind: 'refused' }
  | { kind: 'offline' }
  | { kind: 'retry'; afterMs?: number; newKey: boolean };

const ALREADY_EXISTS: string = ErrorCode.AlreadyExists;

/** What an answer leaves to do, by the rules the queue replays by. */
function verdictOf({ data, error, settled }: UploadAnswer): Verdict {
  if (settled) return { kind: 'sent' };
  const payload = extractMutationPayload(data);
  const typename = payload?.__typename;
  if (typename && !isErrorTypename(typename)) {
    if (refusedBatchRowCode(payload) !== null) return { kind: 'refused' };
    if (transientBatchRowCode(payload) !== null) {
      // A resend under the same key answers the element as it failed.
      return { kind: 'retry', newKey: true };
    }
    return { kind: 'sent' };
  }
  if (typename) {
    // An id already taken is this row, put by a send whose answer was lost: a
    // phone whose ids an earlier upload left behind sends its rows as copies.
    if (payload.code === ALREADY_EXISTS) return { kind: 'sent' };
    const disposition: unknown = Reflect.get(payload, 'disposition');
    return asDisposition(disposition) === ErrorDisposition.Retry
      ? { kind: 'retry', newKey: false }
      : { kind: 'refused' };
  }
  const queueError = classifyError(error ?? new Error('No answer'));
  if (queueError.type === 'network') return { kind: 'offline' };
  if (queueError.type === 'unknown' || queueError.type === 'conflict') {
    return { kind: 'refused' };
  }
  return {
    kind: 'retry',
    ...(queueError.retryAfterMs !== undefined && {
      afterMs: queueError.retryAfterMs,
    }),
    newKey: false,
  };
}

/** The tables in the order they are sent: each after those its rows name. */
function uploadOrder(
  uploads: AllDeviceUploads,
): readonly [PhoneMadeTable, TableUpload][] {
  const sent = new Map<PhoneMadeTable, TableUpload>();
  for (const table of Object.keys(uploads)) {
    const upload = isTableOf(uploads, table) && uploads[table];
    if (upload && upload.kind === 'sent') sent.set(table, upload);
  }
  const ordered: [PhoneMadeTable, TableUpload][] = [];
  const placed = new Set<string>();
  const place = (table: PhoneMadeTable, path: readonly string[]) => {
    if (placed.has(table)) return;
    if (path.includes(table)) {
      throw new Error(`Upload order loops: ${[...path, table].join(' → ')}`);
    }
    const upload = sent.get(table);
    if (!upload) return;
    for (const before of [...upload.after].sort()) {
      place(before, [...path, table]);
    }
    placed.add(table);
    ordered.push([table, upload]);
  };
  for (const table of [...sent.keys()].sort()) place(table, []);
  return ordered;
}

/** `rows` with each after the rows of its own table it names: a location after its parent. */
function namedFirst(
  table: PhoneMadeTable,
  upload: TableUpload,
  rows: readonly SqlRow[],
): readonly SqlRow[] {
  const unplaced = new Map(rows.map(row => [String(row.id), row]));
  const ordered: SqlRow[] = [];
  const place = (id: string) => {
    const row = unplaced.get(id);
    if (!row) return;
    // Taken out first, so rows naming each other in a loop still go.
    unplaced.delete(id);
    for (const need of upload.needs(row)) {
      if (need.table === table) place(need.id);
    }
    ordered.push(row);
  };
  for (const row of rows) place(String(row.id));
  return ordered;
}

const keyOf = ({ table, id }: UploadedRowRef): string => `${table}:${id}`;
const stepKeyOf = (step: UploadStep): string =>
  step.phase === 'create' ? keyOf(step) : `${keyOf(step)}:finish`;

interface PlannedStep {
  upload: TableUpload;
  row: SqlRow;
  step: UploadStep;
}

/**
 * Sends every row the phone made to the account, in an order that puts each
 * row after the rows it names, then each row's finish, from where `position`
 * left off. A row the server refuses for good is named, and so is each row
 * that names it.
 */
export async function uploadDeviceRows(
  run: UploadRun,
): Promise<readonly NotAdded[]> {
  const { storedOf, rowsOf } = heldRows(run);
  const rows = uploadOrder(run.uploads).map(([table, upload]) => ({
    table,
    upload,
    held: namedFirst(table, upload, storedOf(upload.table)),
  }));
  const notAdded = [...(run.position?.notAdded ?? [])];
  let added = run.position?.added ?? 0;
  const isNamed = (ref: UploadedRowRef): boolean =>
    notAdded.some(other => keyOf(other) === keyOf(ref));
  const context: UploadContext = {
    account: run.account,
    rowsOf,
    isWhole: ref => !isNamed(ref),
  };
  const finishOf = (upload: TableUpload, row: SqlRow): RowSends => ({
    create: null,
    details: upload.finish(row, context),
  });
  const stepsIn = (phase: UploadStep['phase']): PlannedStep[] =>
    rows.flatMap(({ table, upload, held }) =>
      held
        .filter(
          row => phase === 'create' || upload.finish(row, context).length > 0,
        )
        .map(row => ({
          upload,
          row,
          step: { table, id: String(row.id), phase },
        })),
    );
  const planned = [...stepsIn('create'), ...stepsIn('finish')];
  const after = run.position?.after;
  const resumed = after
    ? planned.findIndex(({ step }) => stepKeyOf(step) === stepKeyOf(after)) + 1
    : 0;
  const refused = new Set(
    notAdded.filter(({ part }) => part !== 'details').map(keyOf),
  );
  const nameMissing = (
    { upload, row, step: { table, id } }: PlannedStep,
    missing: 'row' | 'details',
  ) => {
    const ref = { table, id };
    if (missing === 'row') refused.add(keyOf(ref));
    if (isNamed(ref)) return;
    notAdded.push({
      ...ref,
      label: upload.label(row, context),
      ...(missing === 'details' && { part: missing }),
    });
  };
  const report = (answered: number, state: UploadState) =>
    run.onProgress({ answered, total: planned.length, state });

  report(resumed, 'sending');
  for (const [index, planning] of planned.entries()) {
    if (index < resumed) continue;
    const { upload, row, step } = planning;
    const ref = { table: step.table, id: step.id };
    const finishing = step.phase === 'finish';
    // A row already named isn't finished, nor a part of one sent; a row
    // naming a refused one isn't sent, and is named itself.
    const whole = finishing ? ref : upload.partOf(row);
    const named = whole !== null && refused.has(keyOf(whole));
    const blocked =
      !finishing && upload.needs(row).some(need => refused.has(keyOf(need)));
    const sends = finishing
      ? finishOf(upload, row)
      : upload.sends(row, context);
    const leavesOut = sends.create === null && sends.details.length === 0;
    const isSkipped = named || leavesOut;
    const { missing, notMade }: SentRow = isSkipped
      ? { missing: null, notMade: [] }
      : blocked
      ? { missing: 'row', notMade: [] }
      : await sendRow(run, sends, stepKeyOf(step), state =>
          report(index, state),
        );
    if (missing !== 'row' && !isSkipped && !finishing) added += 1;
    if (missing) nameMissing(planning, missing);
    for (const made of notMade) {
      const its = planned.find(
        other =>
          other.step.phase === 'create' && keyOf(other.step) === keyOf(made),
      );
      if (its) nameMissing(its, 'row');
    }
    run.savePosition({ after: step, added, notAdded });
    report(index + 1, 'sending');
  }
  return notAdded;
}

/** Each table's rows, read and decoded once: no one changes them during a run. */
function heldRows(run: UploadRun): {
  storedOf: UploadRun['rowsOf'];
  rowsOf: UploadContext['rowsOf'];
} {
  const stored = new Map<string, readonly SqlRow[]>();
  const decoded = new Map<string, readonly unknown[]>();
  const storedOf: UploadRun['rowsOf'] = table => {
    const rows = stored.get(table.name) ?? run.rowsOf(table);
    stored.set(table.name, rows);
    return rows;
  };
  return {
    storedOf,
    rowsOf: <TRow>(table: RowTable<TRow, unknown>) => {
      const rows =
        decoded.get(table.name) ??
        storedOf(table).map(row => decodeRow(table, row));
      decoded.set(table.name, rows);
      // Each entry is its own table's row type, which a map's key can't carry.
      return rows as readonly TRow[];
    },
  };
}

/** What the server refused for good of a row, and the rows of their own it would have made. */
interface SentRow {
  missing: 'row' | 'details' | null;
  notMade: readonly UploadedRowRef[];
}

/** Sends what a row is made of. */
async function sendRow(
  run: UploadRun,
  { create, details }: RowSends,
  rowKey: string,
  onState: (state: UploadState) => void,
): Promise<SentRow> {
  const created = create && (await takenAs(run, create, rowKey, onState));
  if (create && !created) return { missing: 'row', notMade: [] };
  let missing: SentRow['missing'] = null;
  const notMade: UploadedRowRef[] = [];
  for (const [index, detail] of details.entries()) {
    const key = `${rowKey}:${index + 1}`;
    if (await takenAs(run, detail, key, onState, created?.data)) continue;
    if (detail.makes) notMade.push(detail.makes);
    else missing = 'details';
  }
  return { missing, notMade };
}

/** Sends one mutation until the server answers it; null when refused for good. */
async function takenAs(
  run: UploadRun,
  send: UploadSend,
  key: string,
  onState: (state: UploadState) => void,
  created?: unknown,
): Promise<UploadAnswer | null> {
  let failed = 0;
  let keyAttempt = 0;
  const moving = (): UploadState =>
    failed < TRIES_UNTIL_STUCK ? 'sending' : 'stuck';
  for (;;) {
    if (!run.isCurrent()) throw new UploadStoppedError();
    // The API takes 1 to 64 letters, digits, '-' or '_': a step's hex
    // digest fits, and is the same on every resend.
    const idempotencyKey = sha256(
      keyAttempt === 0 ? key : `${key}:retry-${keyAttempt}`,
    );
    const answer = await send.run(
      { skipQueueLink: true, idempotencyKey },
      created,
    );
    // A session that ended meanwhile fails the send, not the row.
    if (!run.isCurrent()) throw new UploadStoppedError();
    const verdict = verdictOf(answer);
    if (verdict.kind === 'sent' || verdict.kind === 'refused') {
      if (moving() === 'stuck') onState('sending');
      return verdict.kind === 'sent' ? answer : null;
    }
    let afterMs: number | undefined;
    if (verdict.kind === 'offline') {
      onState('offline');
      const cameBack = await run.untilInReach();
      onState(moving());
      if (cameBack) continue;
    } else {
      if (verdict.newKey) keyAttempt += 1;
      afterMs = verdict.afterMs;
    }
    // A failed request can come before the phone notices the connection went.
    const waitMs = afterMs ?? calculateRetryDelay(failed, UPLOAD_RETRY_BASE_MS);
    failed += 1;
    if (moving() === 'stuck') onState('stuck');
    await run.wait(waitMs);
  }
}
