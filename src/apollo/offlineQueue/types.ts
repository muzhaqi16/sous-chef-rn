import type { DocumentNode } from 'graphql';
import type {
  ApolloCache,
  DefaultContext,
  OperationVariables,
} from '@apollo/client';
import type { LocalInputs, PendingWrite } from '#replica/pendingWrite';
import type { Typename } from '#apollo/utils/entityKey';

export enum QueueStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  FAILED = 'failed',
  AUTH_ERROR = 'auth_error',
  SUCCESS = 'success', // Kept briefly after replay, for reconciliation.
  /** The server would not take it. Kept, unsent, for the person to decide. */
  REFUSED = 'refused',
}

/** A write the queue had no room for. */
export const QUEUE_FULL_CODE = 'QUEUE_FULL';

/**
 * The queue is at capacity with nothing terminal to evict — full of un-synced
 * work. Refusing the enqueue is deliberate: dropping the oldest PENDING op
 * instead would break create→update dependency chains.
 */
export class QueueCapacityError extends Error {
  constructor(
    message = 'Too many unsynced changes. Reconnect to sync before making more changes.',
  ) {
    super(message);
    this.name = 'QueueCapacityError';
  }
}

/** What a change is kept under when the queue had no room for it. */
export const queueFullError = (): QueueError => ({
  type: 'unknown',
  message: 'Offline queue is full — change could not be queued',
  code: QUEUE_FULL_CODE,
  timestamp: Date.now(),
  retryable: false,
});

/** What a row of a batch was refused for. */
export interface RowRefusal {
  code?: string;
  /** The input it was refused on, where the server named one. */
  field?: string;
}

export interface QueueError {
  /**
   * `stale-reference` is not `server`: it retries after a vocabulary refresh,
   * where a deferral would replay the dead id until the entry ages out.
   * `conflict` is withdrawn, never re-sent: a stale optimistic lock only fails.
   */
  type:
    | 'network'
    | 'auth'
    | 'server'
    | 'stale-reference'
    | 'conflict'
    | 'unknown';
  message: string;
  code?: string;
  /** The input the server refused the write on, where it named one. */
  field?: string;
  /** What each refused row of a batch was refused for, by its id. */
  rows?: Readonly<Record<string, RowRefusal>>;
  timestamp: number;
  retryable: boolean;
  /** The wait a refusal asks for: its operation's when `entryScoped`, else every drain's. */
  retryAfterMs?: number;
  /** A fault on the server's side that may be this write's own: it is counted. */
  fault?: boolean;
  /** A deferral that is this write's alone, so the rest of the pass still runs. */
  entryScoped?: boolean;
}

/** Named cache values a replay reads, captured when queued (`unit:<id>` → symbol). */
export type ReplayInputs = Readonly<Partial<Record<string, string>>>;

export interface QueuedMutation {
  id: string; // UUID of the queue entry itself, not of any entity.
  userId: string; // Scopes replay; a queue is never drained for another user.
  operationName: string;

  mutation: DocumentNode;
  variables: OperationVariables;
  context?: DefaultContext; // Allowlisted replay context: localFirst, the key.
  /**
   * The cache values the replay reads, captured when queued so a row that
   * leaves the cache stays replayable. Absent on entries queued before it.
   */
  replayInputs?: ReplayInputs;
  /** The pending write it carries, for an operation with a local write. */
  pendingWrite?: { id: string; inputs: LocalInputs };
  /**
   * What it last went out as, until the server refuses it: the server may hold
   * that key with that input. Apart from `variables`, which its rows read.
   */
  sent?: { key: string; variables: OperationVariables };
  /** What the person calls what it changes, named when it was made. */
  name?: string;
  /** What it stays in order behind, beyond the rows it names (`LocalWrite.orderedBy`). */
  orderedBy?: string;

  status: QueueStatus;
  /** When this entry was queued. The drain replays in this order. */
  createdAt: number;
  /**
   * The age the replay window counts from, when it differs from `createdAt`:
   * a coalesced move carries the first move's, a retried change its own. Kept
   * apart from `createdAt` because that one also decides delivery order.
   */
  agedFrom?: number;
  updatedAt: number;
  processedAt?: number;

  retryCount: number;
  maxRetries: number;
  lastError?: QueueError;
  /** The server faults it met across drains, one each however often retried. */
  faults?: WriteFaults;
  /** The entity a refused change was to, for the person's list. */
  refusedResource?: string;
  /** The refused entry this needs the row or the result of, which it follows. */
  heldBy?: string;
  /** The person chose to send it again, so it goes at the version its row is at. */
  overwrites?: boolean;
  /** How often a conflict sent it again at the row's current version. */
  conflictResends?: number;

  requiresAuth: boolean;
}

export interface WriteFaults {
  count: number;
  firstAt: number;
  lastAt: number;
}

export interface QueueStats {
  total: number;
  pending: number;
  processing: number;
  failed: number;
  authErrors: number;
  oldestMutationAge?: number; // Age of oldest pending mutation in ms
}

/** Queue size is bounded in queueStore; max retries ride on each mutation. */
export interface QueueConfig {
  retryDelayMs: number; // Base for the exponential backoff.
  processingTimeoutMs: number;
}

export interface ProcessingResult {
  success: boolean;
  mutationId: string;
  error?: QueueError;
  serverResponse?: Record<string, unknown>;
  // A transient error returned the mutation to PENDING: the drain loop holds
  // back the entries that depend on it rather than replaying ahead of it.
  deferred?: boolean;
  // `transport`: the API's own state (unreachable, 5xx, pacing), so the drain
  // pauses. `entry`: a verdict scoped to this row (DEADLOCK), so it alone waits.
  deferralScope?: 'entry' | 'transport';
}

export interface FailedMutationInfo {
  mutationId: string;
  operationName: string;
  entityType: Typename | null;
  entityId: string | null;
  /**
   * The type the write's input names its subject as: what the user is told was
   * not saved when the cache does not hold the row (a removal evicts it).
   */
  subjectType: string | null;
  /**
   * The refused write's own variables. The generic evict of
   * `entityType`/`entityId` covers a create; an operation that also UNLINKED
   * something needs its own withdrawal, which needs to know which row.
   */
  variables: OperationVariables;
  /** Dropping it undoes the write; nothing else is withdrawn. */
  pendingWriteId?: string;
  error: QueueError;
}

export type FailureHandler = (info: FailedMutationInfo) => void;

/** What the person did to their own new row that the one it merged into does not follow. */
export type UnfollowedChange = 'removal' | 'change';

/**
 * Told when a row the person made merged into one that stays as it was, whatever
 * they did to theirs since; `entityType` is the surviving one's, if known.
 */
export type MergedRowKeptHandler = (
  entityType: Typename | null,
  unfollowed: UnfollowedChange,
) => void;

/**
 * A create the server merged into a row it already held (`outcome: MERGED`):
 * writes still queued against the minted id move to the surviving row.
 */
export interface RowAdoption {
  mintedId: string;
  survivingId: string;
  /** The surviving row's version, the base a moved write is sent at. */
  version: number | undefined;
  /** The input of a write naming the minted row by now, where not the same one on the surviving row. */
  restate?: (input: Record<string, unknown>) => Record<string, unknown>;
  /** Set where the surviving row stays as it was, which the person is told. */
  unfollowed?: UnfollowedChange;
  /** What the rows are, for a surviving one the device may not hold yet. */
  entityType?: Typename;
}

/**
 * Settles a replay the server ACCEPTED but resolved differently than the local
 * write assumed — a replay runs with no `update` callback, so normalization is
 * all it gets. A merged create is reported through `adopt`, `waiting` being every
 * other write still to land, oldest first: what the person asked for since.
 */
export type ReplayReconciler = (
  cache: ApolloCache,
  variables: OperationVariables,
  data: unknown,
  adopt?: (adoption: RowAdoption) => void,
  waiting?: readonly PendingWrite[],
) => void;

/** Keyed by operation name, every entry IDEMPOTENT: a drain can re-run one settled. */
export type ReplayReconcilerTable = Record<string, ReplayReconciler>;

/**
 * What is left of a write to send, as a write of its own. `mutation` names
 * another document where it cannot go on as the first: a list create's lines
 * become an add to the list it made, as a create resent for it is refused.
 */
export type NarrowedEntry = Pick<
  QueuedMutation,
  'variables' | 'pendingWrite' | 'name'
> & {
  mutation?: DocumentNode;
};

/**
 * A batch narrowed to its elements at `places`, as the entry they become: a
 * write of its own, so a retry of the refused ones never re-sends a row that
 * landed. Null keeps it whole.
 */
export type BatchNarrower = (
  mutation: QueuedMutation,
  places: ReadonlySet<number>,
) => NarrowedEntry | null;

/**
 * What an answer leaves to send of what was asked, null for nothing. `waiting` is
 * a reconciler's, before any follows a merge. IDEMPOTENT: a replay a killed app
 * sends again leaves it again.
 */
export type ReplayFollowUp = (
  mutation: QueuedMutation,
  data: unknown,
  waiting: readonly PendingWrite[],
) => NarrowedEntry | null;
