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
import type {
  AllDeviceUploads,
  TableUpload,
  UploadAccount,
  UploadAnswer,
  UploadContext,
  UploadedRowRef,
} from './deviceUploads';

/** A row the account didn't take, named as the person knows it. */
export interface NotAdded extends UploadedRowRef {
  label: string;
}

/** A row's create, or its finish once every table is sent. */
export interface UploadStep extends UploadedRowRef {
  phase: 'create' | 'finish';
}

/** Where an upload stands: the last step answered, and what wasn't added. */
export interface UploadPosition {
  after: UploadStep | null;
  notAdded: readonly NotAdded[];
}

export interface UploadProgress {
  answered: number;
  total: number;
  /** No connection: it goes on once there is one. */
  waiting: boolean;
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
export function uploadOrder(
  uploads: AllDeviceUploads,
): readonly [string, TableUpload][] {
  const sent = new Map<string, TableUpload>();
  for (const upload of Object.values(uploads)) {
    if (upload.kind === 'sent') sent.set(upload.table.name, upload);
  }
  const ordered: [string, TableUpload][] = [];
  const placed = new Set<string>();
  const place = (table: string, path: readonly string[]) => {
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
  const rows = uploadOrder(run.uploads).map(([table, upload]) => ({
    table,
    upload,
    held: run.rowsOf(upload.table),
  }));
  const stepsIn = (phase: UploadStep['phase']): PlannedStep[] =>
    rows.flatMap(({ table, upload, held }) =>
      held
        .filter(row => phase === 'create' || upload.finish(row).length > 0)
        .map(row => ({
          upload,
          row,
          step: { table, id: String(row.id), phase },
        })),
    );
  const planned = [...stepsIn('create'), ...stepsIn('finish')];
  const context: UploadContext = {
    account: run.account,
    rowsOf: table => run.rowsOf(table).map(row => decodeRow(table, row)),
  };
  const after = run.position?.after;
  const resumed = after
    ? planned.findIndex(({ step }) => stepKeyOf(step) === stepKeyOf(after)) + 1
    : 0;
  const notAdded = [...(run.position?.notAdded ?? [])];
  const refused = new Set(notAdded.map(keyOf));
  const report = (answered: number, waiting: boolean) =>
    run.onProgress({ answered, total: planned.length, waiting });

  report(resumed, false);
  for (const [index, { upload, row, step }] of planned.entries()) {
    if (index < resumed) continue;
    const ref = { table: step.table, id: step.id };
    const finishing = step.phase === 'finish';
    // A row already named isn't finished, nor a part of one sent; a row
    // naming a refused one isn't sent, and is named itself.
    const whole = finishing ? ref : upload.partOf(row);
    const named = whole !== null && refused.has(keyOf(whole));
    const blocked =
      !finishing && upload.needs(row).some(need => refused.has(keyOf(need)));
    const sends = finishing ? upload.finish(row) : upload.sends(row, context);
    const added =
      named ||
      (!blocked &&
        (await sendRow(run, sends, stepKeyOf(step), waiting =>
          report(index, waiting),
        )));
    if (!added) {
      notAdded.push({ ...ref, label: upload.label(row, context) });
      refused.add(keyOf(ref));
    }
    run.savePosition({ after: step, notAdded });
    report(index + 1, false);
  }
  return notAdded;
}

/** Sends a row's mutations in turn; false once the server refuses one for good. */
async function sendRow(
  run: UploadRun,
  sends: ReturnType<TableUpload['sends']>,
  rowKey: string,
  onWaiting: (waiting: boolean) => void,
): Promise<boolean> {
  for (const [index, send] of sends.entries()) {
    const key = index === 0 ? rowKey : `${rowKey}:${index}`;
    let attempt = 0;
    let keyAttempt = 0;
    for (;;) {
      if (!run.isCurrent()) throw new UploadStoppedError();
      // The API takes 1 to 64 letters, digits, '-' or '_': a step's hex
      // digest fits, and is the same on every resend.
      const idempotencyKey = sha256(
        keyAttempt === 0 ? key : `${key}:retry-${keyAttempt}`,
      );
      const answer = await send.run({ skipQueueLink: true, idempotencyKey });
      // A session that ended meanwhile fails the send, not the row.
      if (!run.isCurrent()) throw new UploadStoppedError();
      const verdict = verdictOf(answer);
      if (verdict.kind === 'sent') break;
      if (verdict.kind === 'refused') return false;
      let afterMs: number | undefined;
      if (verdict.kind === 'offline') {
        onWaiting(true);
        const cameBack = await run.untilInReach();
        onWaiting(false);
        if (cameBack) continue;
      } else {
        if (verdict.newKey) keyAttempt += 1;
        afterMs = verdict.afterMs;
      }
      // A failed request can come before the phone notices the connection went.
      await run.wait(
        afterMs ?? calculateRetryDelay(attempt, UPLOAD_RETRY_BASE_MS),
      );
      attempt += 1;
    }
  }
  return true;
}
