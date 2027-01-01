import type { DocumentNode } from 'graphql';
import { storage } from '#store/deviceStorage';
import type {
  NarrowedEntry,
  QueuedMutation,
  QueueError,
  QueueStats,
} from './types';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { QueueCapacityError, QueueStatus } from './types';
import { logger } from '#utils/environment';
import {
  dependencyIdsOf,
  holdsBack,
  localWriteOf,
  pendingWriteOf,
  queuedSubject,
  supersedesChanges,
  withoutSubjects,
} from './queuedSubject';
import { heldAsSent } from './prepareReplay';
import { OPERATION_ID_REUSED_CODE } from './queueErrorPolicy';
import { MUTATION_DOCUMENTS } from '#graphql/generated/mutationDocuments.generated';
import { isOwnKey } from '#domain/isOwnKey';
import { isRecord } from '#utils/isRecord';
import { generateId } from '#utils/generateId';
import type { PendingWrite } from '#replica/pendingWrite';
import { replayWindowMs } from './replayWindow';

export const QUEUE_STORAGE_KEY = 'apollo-mutation-queue';
const CURRENT_USER_KEY = 'apollo-queue-current-user';

// Hard cap on total queued mutations across all users. When reached, terminal
// (SUCCESS/FAILED) entries are evicted first; a queue full of un-synced work
// rejects the enqueue rather than dropping a PENDING op mid dependency chain.
const MAX_QUEUE_SIZE = 500;

/**
 * Not replayed as things stand. AUTH_ERROR is terminal for bookkeeping only
 * ({@link QueueStore.revivePendingAuthErrors} revives it on sign-in), but must
 * stay evictable or accumulated auth failures wedge the queue at capacity.
 */
function isTerminal(status: QueueStatus): boolean {
  return (
    status === QueueStatus.SUCCESS ||
    status === QueueStatus.FAILED ||
    status === QueueStatus.AUTH_ERROR
  );
}

/**
 * A refused write as it can go again: under a new key where the server holds
 * its own with other input, which it would refuse every time.
 */
const withUsableKey = (refused: QueuedMutation): QueuedMutation =>
  refused.pendingWrite && refused.lastError?.code === OPERATION_ID_REUSED_CODE
    ? {
        ...refused,
        pendingWrite: { ...refused.pendingWrite, id: generateId() },
        sent: undefined,
      }
    : refused;

const isOlderThan = (
  { agedFrom, createdAt }: Pick<QueuedMutation, 'agedFrom' | 'createdAt'>,
  ageMs: number,
): boolean => (agedFrom ?? createdAt) <= Date.now() - ageMs;

/**
 * Past the server's dedup horizon, where a send can apply a second time, so a
 * PENDING entry this old is marked FAILED rather than replayed.
 */
export const isPastSyncWindow = (
  entry: Pick<QueuedMutation, 'agedFrom' | 'createdAt'>,
): boolean => isOlderThan(entry, replayWindowMs());

type StoredEntry = Omit<QueuedMutation, 'mutation'>;

/** What the server has not taken: pending, replaying, or parked for re-auth. */
const UNDELIVERED: readonly QueueStatus[] = [
  QueueStatus.PENDING,
  QueueStatus.PROCESSING,
  QueueStatus.AUTH_ERROR,
];

/** The memoized id sets the queue derives; any queue change drops them all. */
type IdSet = 'pending' | 'unconfirmed' | 'undelivered';

/**
 * The stored format, bumped with each breaking API contract: a queue an
 * earlier build wrote holds that contract's writes, so it is cleared unsent.
 */
const QUEUE_FORMAT = 7;

/** Entries without their documents: each is sent as this build's document. */
interface QueueBlob {
  v: typeof QUEUE_FORMAT;
  entries: StoredEntry[];
}

const isCurrentQueue = (value: unknown): value is QueueBlob =>
  isRecord(value) && value.v === QUEUE_FORMAT && Array.isArray(value.entries);

function serializeQueue(mutations: readonly QueuedMutation[]): string {
  const blob: QueueBlob = {
    v: QUEUE_FORMAT,
    entries: mutations.map(({ mutation: _document, ...entry }) => entry),
  };
  return JSON.stringify(blob);
}

/** This build's document for an operation; undefined for one it does not declare. */
const currentDocumentOf = (operationName: string): DocumentNode | undefined =>
  isOwnKey(MUTATION_DOCUMENTS, operationName)
    ? MUTATION_DOCUMENTS[operationName]?.()
    : undefined;

/** User-scoped mutation queue persisted to MMKV. */
export class QueueStore {
  // Write-through in-memory cache: updated on every write, invalidated on a
  // user change, so MMKV reads and JSON parsing don't repeat.
  private cache: QueuedMutation[] | null = null;

  // Mirror of CURRENT_USER_KEY (undefined = not yet read) plus the memoized
  // id sets. The connection merge and the queue link read them on every
  // write, so without these each costs an MMKV read and a rebuild.
  private currentUserId: string | null | undefined = undefined;
  private idSets = new Map<IdSet, Set<string>>();
  private refused: QueuedMutation[] | null = null;
  private lastRefused: QueuedMutation[] = [];
  /** Entries a send in this run still holds, which a drain must leave alone. */
  private sending = new Set<string>();
  /** While {@link atOnce} runs: whether it has changed the queue. */
  private batch: { hasChanged: boolean } | null = null;

  // Lets UI read live queue state (the offline banner's pending count) through
  // useSyncExternalStore instead of polling MMKV.
  private listeners = new Set<() => void>();

  /** `useSyncExternalStore`-compatible; returns an unsubscribe function. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners(): void {
    this.listeners.forEach(listener => {
      try {
        listener();
      } catch (error) {
        logger.error('Queue: change listener threw:', error);
      }
    });
  }

  private loadQueue(): QueuedMutation[] {
    try {
      if (this.cache !== null) {
        return this.cache;
      }

      const queueJson = storage.getString(QUEUE_STORAGE_KEY);
      if (!queueJson) {
        this.cache = [];
        return [];
      }

      const blob: unknown = JSON.parse(queueJson);
      if (!isCurrentQueue(blob)) {
        storage.remove(QUEUE_STORAGE_KEY);
        this.cache = [];
        return [];
      }
      const queue = blob.entries.flatMap(entry => {
        const mutation = currentDocumentOf(entry.operationName);
        if (mutation) return [{ ...entry, mutation }];
        logger.warn(`Queue: dropped ${entry.operationName}, not in this build`);
        return [];
      });

      this.cache = queue;

      return queue;
    } catch (error) {
      logger.error('Failed to load queue from storage:', error);
      // Read once: the next save replaces what could not be read. Storage
      // that is not open yet is not that, so the next read tries again.
      if (storage.isReady()) this.cache = [];
      return [];
    }
  }

  /**
   * Stores what `change` does to the queue in one write, also where it throws:
   * an app closed meanwhile finds all of it or none.
   */
  atOnce<T>(change: () => T): T {
    if (this.batch) return change();
    const batch = { hasChanged: false };
    this.batch = batch;
    try {
      return change();
    } finally {
      this.batch = null;
      if (batch.hasChanged) this.saveQueue(this.loadQueue());
    }
  }

  private saveQueue(mutations: QueuedMutation[]): void {
    try {
      // A queued mutation carries its full variables, so it is written only to
      // the encrypted instance. The in-memory cache below still updates, so a
      // quarantined session queues and replays normally within its lifetime.
      if (this.batch) {
        this.batch.hasChanged = true;
      } else if (!storage.isRecovery()) {
        storage.set(QUEUE_STORAGE_KEY, serializeQueue(mutations));
      }

      this.cache = mutations;
    } catch (error) {
      logger.error('Failed to save queue to storage:', error);
    }
    this.idSets.clear();
    this.refused = null;
    this.notifyListeners();
  }

  getCurrentUserId(): string | null {
    if (this.currentUserId === undefined) {
      this.currentUserId = storage.getString(CURRENT_USER_KEY) ?? null;
    }
    return this.currentUserId;
  }

  setCurrentUserId(userId: string): void {
    if (!storage.isRecovery()) {
      storage.set(CURRENT_USER_KEY, userId);
    }
    this.currentUserId = userId;
    this.idSets.clear();
    this.refused = null;
    // The pending count is user-scoped, so a user switch changes it even
    // though the queue contents didn't.
    this.notifyListeners();
  }

  clearCurrentUserId(): void {
    storage.remove(CURRENT_USER_KEY);
    this.currentUserId = null;
    this.idSets.clear();
    this.refused = null;
    this.notifyListeners();
  }

  addMutation(mutation: QueuedMutation): void {
    const queue = this.loadQueue();

    if (
      supersedesChanges(mutation) &&
      this.supersedeByDelete(queue, mutation)
    ) {
      return;
    }

    // Never drop a PENDING op: it would break a create→update chain. Evict a
    // reconciled entry first; an AUTH_ERROR still has its change on screen, so
    // it goes only when nothing else can. With none terminal, enqueue refuses.
    const held = queue.filter(m => m.status !== QueueStatus.REFUSED);
    if (
      mutation.status !== QueueStatus.REFUSED &&
      held.length >= MAX_QUEUE_SIZE
    ) {
      const reconciled = (m: QueuedMutation): boolean =>
        m.status === QueueStatus.SUCCESS || m.status === QueueStatus.FAILED;
      const preferred = queue.findIndex(reconciled);
      const evictIndex =
        preferred !== -1
          ? preferred
          : queue.findIndex(m => isTerminal(m.status));
      if (evictIndex === -1) {
        logger.warn(
          'Queue at capacity with no terminal entries — rejecting enqueue',
        );
        throw new QueueCapacityError();
      }
      queue.splice(evictIndex, 1);
    }

    queue.push(mutation);
    this.saveQueue(queue);

    logger.debug(
      `📥 Queue: Added mutation ${mutation.operationName} (${mutation.id}) for user ${mutation.userId}`,
    );
  }

  /**
   * Drops the pending (or re-auth-parked, non-minting) writes to the rows a
   * delete removes. The delete follows the rest: a create that went out, whose
   * row the server may hold, and one a later unsent write still needs, such as
   * a list's with lines queued for it. A row the server never had leaves the
   * delete, which goes once it names none. Returns whether it settled the enqueue.
   */
  private supersedeByDelete(
    queue: QueuedMutation[],
    deletion: QueuedMutation,
  ): boolean {
    const deletedIds = new Set(queuedSubject(deletion).subjectIds);
    if (deletedIds.size === 0) return false;

    const kept: QueuedMutation[] = [];
    let oldest = Infinity;
    const mintedHere = new Set<string>();
    // Newest first, as a write is queued after what it needs.
    const needed = new Set<string>();
    // The rows kept writes change, as a batch does beside others or an edit to a
    // copied meal behind its plan: each needs what makes the row, nothing else.
    const changed = new Set<string>();
    for (const m of [...queue].reverse()) {
      const { subjectIds, mintedIds } = queuedSubject(m);
      const mayHaveLanded = mintedIds.length > 0 && heldAsSent(m) !== undefined;
      // A completed list's moved lines stand on another, whatever becomes of it.
      const makesRowsElsewhere =
        mintedIds.length > 0 && !mintedIds.some(id => subjectIds.includes(id));
      const superseded =
        m.userId === deletion.userId &&
        !mayHaveLanded &&
        !makesRowsElsewhere &&
        (m.status === QueueStatus.PENDING ||
          (m.status === QueueStatus.AUTH_ERROR && mintedIds.length === 0)) &&
        subjectIds.length > 0 &&
        subjectIds.every(id => deletedIds.has(id)) &&
        ![...subjectIds, ...mintedIds].some(id => needed.has(id)) &&
        !mintedIds.some(id => changed.has(id));
      if (!superseded) {
        kept.unshift(m);
        if (UNDELIVERED.includes(m.status)) {
          dependencyIdsOf(m).forEach(id => needed.add(id));
          holdsBack(m).forEach(id => changed.add(id));
        }
        continue;
      }
      oldest = Math.min(oldest, m.agedFrom ?? m.createdAt);
      mintedIds.forEach(id => mintedHere.add(id));
    }
    const supersededCount = queue.length - kept.length;
    if (supersededCount === 0) return false;

    logger.debug(
      `🔄 Queue: ${
        deletion.operationName
      } supersedes ${supersededCount} pending write(s) to ${[
        ...deletedIds,
      ].join(', ')}`,
    );
    const variables = withoutSubjects(deletion, mintedHere);
    if (variables) {
      kept.push({
        ...deletion,
        variables,
        agedFrom: deletion.agedFrom ?? oldest,
      });
    }
    this.saveQueue(kept);
    return true;
  }

  /**
   * Narrows the pending writes of the operation queued before `later` to what
   * it leaves them to send, as its write declares (`narrowsEarlier`); one left
   * with nothing goes. A narrowed one is a new write under a new key, since the
   * server may hold the old key with the old input (`OPERATION_ID_REUSED`).
   * Returns the new writes, which the screen shows in place of the old.
   */
  narrowEarlier(later: QueuedMutation): PendingWrite[] {
    const write = localWriteOf(later.mutation);
    if (!write?.narrowsEarlier) return [];
    const queue = this.loadQueue();
    const at = queue.findIndex(m => m.id === later.id);
    const kept: QueuedMutation[] = [];
    const narrowed: QueuedMutation[] = [];
    for (const [index, m] of queue.entries()) {
      const body = m.pendingWrite && {
        variables: m.variables,
        inputs: m.pendingWrite.inputs,
      };
      const left =
        body &&
        index < at &&
        m.operationName === later.operationName &&
        m.userId === later.userId &&
        m.status === QueueStatus.PENDING
          ? write.narrowsEarlier(body, later.variables)
          : body;
      if (left === body) {
        kept.push(m);
      } else if (left) {
        const entry: QueuedMutation = {
          ...m,
          variables: left.variables,
          pendingWrite: { id: generateId(), inputs: left.inputs },
          updatedAt: Date.now(),
        };
        kept.push(entry);
        narrowed.push(entry);
      }
    }
    if (kept.length === queue.length && narrowed.length === 0) return [];
    logger.debug(
      `🔄 Queue: ${later.operationName} narrows ${
        queue.length - kept.length + narrowed.length
      } earlier pending write(s)`,
    );
    this.saveQueue(kept);
    return narrowed.flatMap(pendingWriteOf);
  }

  removeMutation(mutationId: string): boolean {
    const queue = this.loadQueue();
    const initialLength = queue.length;
    const filtered = queue.filter(m => m.id !== mutationId);

    if (filtered.length < initialLength) {
      this.saveQueue(filtered);
      logger.debug(`📤 Queue: Removed mutation ${mutationId}`);
      return true;
    }

    return false;
  }

  updateMutation(
    mutationId: string,
    updates: Partial<Omit<QueuedMutation, 'id' | 'userId' | 'mutation'>>,
  ): boolean {
    return this.patch(mutationId, updates);
  }

  /** A batch narrowed to its failed elements, under the document it names. */
  narrow(
    mutationId: string,
    { mutation, ...narrowed }: NarrowedEntry,
  ): boolean {
    return this.patch(mutationId, {
      ...narrowed,
      ...(mutation && { mutation, operationName: operationNameOf(mutation) }),
    });
  }

  /** An entry as those it becomes, saved at once: a killed app loses none. */
  part(mutationId: string, parts: readonly QueuedMutation[]): void {
    this.saveQueue(
      this.loadQueue().flatMap(m => (m.id === mutationId ? parts : [m])),
    );
  }

  private patch(
    mutationId: string,
    updates: Partial<Omit<QueuedMutation, 'id' | 'userId'>>,
  ): boolean {
    const queue = this.loadQueue();
    const index = queue.findIndex(m => m.id === mutationId);

    const existing = queue[index];
    if (!existing) return false;

    queue[index] = {
      ...existing,
      ...updates,
      updatedAt: Date.now(),
    };

    this.saveQueue(queue);
    return true;
  }

  getMutationsForUser(userId: string, status?: QueueStatus): QueuedMutation[] {
    const queue = this.loadQueue();
    let filtered = queue.filter(m => m.userId === userId);

    if (status) {
      filtered = filtered.filter(m => m.status === status);
    }

    return filtered;
  }

  /** Pending mutations for a user, oldest first. */
  getPendingMutationsForUser(userId: string): QueuedMutation[] {
    return this.getMutationsForUser(userId, QueueStatus.PENDING).sort(
      (a, b) => a.createdAt - b.createdAt,
    );
  }

  /**
   * Drains are serialized, so a PROCESSING entry at drain start is debris from
   * a process killed mid-replay. Re-replaying a possibly-committed op is safe,
   * as replays are idempotent.
   */
  resetProcessingToPending(userId: string): number {
    const queue = this.loadQueue();
    let reset = 0;
    const updated = queue.map(m => {
      if (
        m.userId !== userId ||
        m.status !== QueueStatus.PROCESSING ||
        this.sending.has(m.id)
      ) {
        return m;
      }
      reset++;
      return { ...m, status: QueueStatus.PENDING, updatedAt: Date.now() };
    });

    if (reset > 0) {
      this.saveQueue(updated);
      logger.info(
        `♻️ Queue: Reset ${reset} stranded PROCESSING mutation(s) to PENDING`,
      );
    }
    return reset;
  }

  /** Whether an undelivered write creates `id`, or a row under it. */
  holdsCreateFor(id: string): boolean {
    return this.loadQueue().some(m => {
      if (!UNDELIVERED.includes(m.status)) return false;
      const { mintedIds } = queuedSubject(m);
      return (
        mintedIds.length > 0 &&
        (mintedIds.includes(id) || dependencyIdsOf(m).includes(id))
      );
    });
  }

  /**
   * PENDING entries past the dedup horizon become FAILED, surfacing through the
   * failure UX instead of double-applying. Age-based, so a FIFO queue expires
   * only a prefix, never a hole mid dependency chain.
   */
  expireStalePending(
    userId: string,
  ): Array<QueuedMutation & { lastError: QueueError }> {
    const queue = this.loadQueue();
    const now = Date.now();
    const expired: Array<QueuedMutation & { lastError: QueueError }> = [];
    const updated = queue.map(m => {
      if (
        m.userId !== userId ||
        m.status !== QueueStatus.PENDING ||
        !isPastSyncWindow(m)
      ) {
        return m;
      }
      const lastError: QueueError = {
        type: 'unknown',
        message: 'Queued change expired: older than the offline sync window',
        code: 'OFFLINE_SYNC_WINDOW_EXPIRED',
        timestamp: now,
        retryable: false,
      };
      const failed = {
        ...m,
        status: QueueStatus.FAILED,
        updatedAt: now,
        processedAt: now,
        lastError,
      };
      expired.push(failed);
      return failed;
    });

    if (expired.length > 0) {
      this.saveQueue(updated);
      logger.warn(
        `🧹 Queue: Expired ${expired.length} PENDING mutation(s) past the sync window`,
      );
    }
    return expired;
  }

  /**
   * Client ids with a still-PENDING mutation; empty when no user is set.
   */
  getPendingClientIds(): Set<string> {
    return this.idsOf(
      'pending',
      [QueueStatus.PENDING],
      m => queuedSubject(m).subjectIds,
    );
  }

  /**
   * Ids minted for a create still PENDING or PROCESSING, which a first page
   * would drop. Narrower than {@link getPendingClientIds}: an update names a row
   * the server owns, and counting it pins it into lists it left.
   */
  getUnconfirmedCreateIds(): Set<string> {
    return this.idsOf(
      'unconfirmed',
      [QueueStatus.PENDING, QueueStatus.PROCESSING],
      m => queuedSubject(m).mintedIds,
    );
  }

  /** The pending writes the server has not taken, in the order they replay. */
  getPendingWrites(): PendingWrite[] {
    const userId = this.getCurrentUserId();
    if (!userId) return [];
    return this.getMutationsForUser(userId)
      .filter(({ status }) => UNDELIVERED.includes(status))
      .sort((a, b) => a.createdAt - b.createdAt)
      .flatMap(pendingWriteOf);
  }

  /** The ids of the pending writes still to land, in the order they are sent. */
  getSendOrder(): string[] {
    return this.getPendingWrites().map(({ id }) => id);
  }

  /** The ids of the pending writes the queue carries, whatever their status. */
  getQueuedWriteIds(): Set<string> {
    return new Set(
      this.loadQueue().flatMap(({ pendingWrite }) =>
        pendingWrite ? [pendingWrite.id] : [],
      ),
    );
  }

  /**
   * What a write the server has not taken yet holds back: pending, replaying,
   * or parked for re-auth. A later write naming one waits behind it, as the
   * drain holds a dependent.
   */
  getUndeliveredIds(): Set<string> {
    return this.idsOf('undelivered', UNDELIVERED, holdsBack);
  }

  private idsOf(
    set: IdSet,
    statuses: readonly QueueStatus[],
    pick: (mutation: QueuedMutation) => readonly string[],
  ): Set<string> {
    const known = this.idSets.get(set);
    if (known) return known;

    const ids = new Set<string>();
    const userId = this.getCurrentUserId();
    if (userId) {
      for (const status of statuses) {
        for (const mutation of this.getMutationsForUser(userId, status)) {
          for (const id of pick(mutation)) ids.add(id);
        }
      }
    }
    this.idSets.set(set, ids);
    return ids;
  }

  getMutation(mutationId: string): QueuedMutation | null {
    const queue = this.loadQueue();
    return queue.find(m => m.id === mutationId) ?? null;
  }

  clearQueueForUser(userId: string): number {
    const queue = this.loadQueue();
    const initialLength = queue.length;
    const filtered = queue.filter(m => m.userId !== userId);

    this.saveQueue(filtered);

    const removedCount = initialLength - filtered.length;
    if (removedCount > 0) {
      logger.debug(
        `🧹 Queue: Cleared ${removedCount} mutations for user ${userId}`,
      );
    }

    return removedCount;
  }

  /** Drops what every other person left waiting on this phone. */
  keepOnlyUser(userId: string): void {
    const queue = this.loadQueue();
    const own = queue.filter(m => m.userId === userId);
    if (own.length < queue.length) this.saveQueue(own);
  }

  /** Clears every user's queue. */
  clearAllQueues(): void {
    storage.remove(QUEUE_STORAGE_KEY);
    this.cache = null;
    this.idSets.clear();
    this.refused = null;
    logger.debug('🧹 Queue: Cleared all mutations');
    this.notifyListeners();
  }

  /** The "changes waiting to sync" count the offline banner shows. */
  getPendingCount(): number {
    const userId = this.getCurrentUserId();
    if (!userId) return 0;
    return this.getMutationsForUser(userId, QueueStatus.PENDING).length;
  }

  getQueueStats(userId?: string): QueueStats {
    const queue = userId ? this.getMutationsForUser(userId) : this.loadQueue();

    const stats: QueueStats = {
      total: queue.length,
      pending: queue.filter(m => m.status === QueueStatus.PENDING).length,
      processing: queue.filter(m => m.status === QueueStatus.PROCESSING).length,
      failed: queue.filter(m => m.status === QueueStatus.FAILED).length,
      authErrors: queue.filter(m => m.status === QueueStatus.AUTH_ERROR).length,
    };

    const pendingMutations = queue.filter(
      m => m.status === QueueStatus.PENDING,
    );
    if (pendingMutations.length > 0) {
      const oldest = Math.min(...pendingMutations.map(m => m.createdAt));
      stats.oldestMutationAge = Date.now() - oldest;
    }

    return stats;
  }

  markMutationFailed(
    mutationId: string,
    error: QueuedMutation['lastError'],
  ): boolean {
    return this.updateMutation(mutationId, {
      status:
        error?.type === 'auth' ? QueueStatus.AUTH_ERROR : QueueStatus.FAILED,
      lastError: error,
      // `cleanupTerminal` ages entries out by this stamp; an unstamped terminal
      // failure lives in the queue forever.
      processedAt: Date.now(),
    });
  }

  /**
   * Saves a write before it goes out, so a killed app replays it. False when it
   * could not be saved: the write still goes, with nothing to bring it back.
   */
  journal(mutation: QueuedMutation): boolean {
    try {
      this.addMutation({ ...mutation, status: QueueStatus.PROCESSING });
    } catch (error) {
      if (!(error instanceof QueueCapacityError)) throw error;
      return false;
    }
    if (!this.getMutation(mutation.id)) return false;
    this.sending.add(mutation.id);
    return true;
  }

  /** The server answered a write sent from {@link journal}. */
  answered(mutationId: string): void {
    this.sending.delete(mutationId);
    this.removeMutation(mutationId);
  }

  /** A write sent from {@link journal} got no answer: the drain carries it now. */
  handBack(mutationId: string): void {
    this.sending.delete(mutationId);
    this.updateMutation(mutationId, { status: QueueStatus.PENDING });
  }

  /** Kept for the person; `heldBy` is the refused entry whose row it needs. */
  markRefused(
    mutationId: string,
    error: QueuedMutation['lastError'],
    kept: { resource?: string; heldBy?: string } = {},
  ): boolean {
    return this.updateMutation(mutationId, {
      status: QueueStatus.REFUSED,
      lastError: error,
      processedAt: Date.now(),
      ...(kept.resource && { refusedResource: kept.resource }),
      ...(kept.heldBy && { heldBy: kept.heldBy }),
    });
  }

  /**
   * The changes the person can act on, oldest first; a follower goes with its
   * parent. One array until the queue changes, for `useSyncExternalStore`.
   */
  getRefused(): QueuedMutation[] {
    if (this.refused) return this.refused;
    const refused = this.getMutationsForUser(
      this.getCurrentUserId() ?? '',
      QueueStatus.REFUSED,
    )
      .filter(m => !m.heldBy)
      .sort((a, b) => a.createdAt - b.createdAt);
    // Every write online changes the queue twice; the list rarely changes.
    const unchanged =
      this.lastRefused.length === refused.length &&
      refused.every((m, index) => m === this.lastRefused[index]);
    this.refused = unchanged ? this.lastRefused : refused;
    this.lastRefused = this.refused;
    return this.refused;
  }

  /** Every refused entry, as a sign-out would lose it. */
  getRefusedCount(): number {
    const userId = this.getCurrentUserId();
    if (!userId) return 0;
    return this.getMutationsForUser(userId, QueueStatus.REFUSED).length;
  }

  /** The id each refused create minted, to the entry that holds it. */
  getRefusedRows(userId: string): Map<string, string> {
    const rows = new Map<string, string>();
    for (const m of this.getMutationsForUser(userId, QueueStatus.REFUSED)) {
      for (const id of queuedSubject(m).mintedIds) {
        rows.set(id, m.heldBy ?? m.id);
      }
    }
    return rows;
  }

  /** How many writes a retry or a discard of a refused entry takes along. */
  getFollowerCount(id: string): number {
    return this.refusedWith(id).filter(m => m.heldBy === id).length;
  }

  /** A refused entry and the entries following it, oldest first. */
  private refusedWith(id: string): QueuedMutation[] {
    return this.loadQueue()
      .filter(
        m =>
          m.status === QueueStatus.REFUSED && (m.id === id || m.heldBy === id),
      )
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  /**
   * Back to the queue with its followers, newest, as the person's latest word
   * on the row, and as old as it was: a retry does not renew the server's dedup
   * record. Returns the writes to show again.
   */
  reopen(id: string): PendingWrite[] {
    const now = Date.now();
    const reopened = new Map(
      this.refusedWith(id).map((m, place): [string, QueuedMutation] => [
        m.id,
        {
          ...withUsableKey(m),
          status: QueueStatus.PENDING,
          createdAt: now + place,
          updatedAt: now,
          retryCount: 0,
          conflictResends: 0,
          overwrites: true,
          agedFrom: m.agedFrom ?? m.createdAt,
          faults: undefined,
          lastError: undefined,
          processedAt: undefined,
          heldBy: undefined,
        },
      ]),
    );
    this.saveQueue(this.loadQueue().map(m => reopened.get(m.id) ?? m));
    return [...reopened.values()].flatMap(pendingWriteOf);
  }

  /** Gone with its followers, none of them sent. */
  discard(id: string): void {
    const ids = new Set(this.refusedWith(id).map(m => m.id));
    this.saveQueue(this.loadQueue().filter(m => !ids.has(m.id)));
  }

  incrementRetry(mutationId: string): boolean {
    const mutation = this.getMutation(mutationId);
    if (!mutation) return false;

    return this.updateMutation(mutationId, {
      retryCount: mutation.retryCount + 1,
      status: QueueStatus.PENDING,
    });
  }

  /** Ages out terminal entries older than 24h, returning what it discarded. */
  cleanupTerminal(): QueuedMutation[] {
    const queue = this.loadQueue();
    const oneDayAgo = Date.now() - 24 * 60 * 60 * 1000;

    const discarded: QueuedMutation[] = [];
    const filtered = queue.filter(m => {
      if (!isTerminal(m.status)) return true;
      if (!m.processedAt) return true;
      if (m.processedAt > oneDayAgo) return true;
      discarded.push(m);
      return false;
    });

    if (discarded.length > 0) {
      this.saveQueue(filtered);
      logger.debug(
        `🧹 Queue: Cleaned up ${discarded.length} old terminal mutations`,
      );
    }

    // Returned, not counted: an AUTH_ERROR entry still has its local change on
    // screen, and ageing it out is when the caller withdraws that change.
    return discarded;
  }

  /**
   * An auth failure is not a refusal — the server never saw the write — so the
   * queue parks it and a successful sign-in makes it replayable again. Retries
   * start fresh: the spent count belongs to a dead token.
   */
  revivePendingAuthErrors(userId: string): number {
    const queue = this.loadQueue();
    let revived = 0;

    for (const mutation of queue) {
      if (mutation.userId !== userId) continue;
      if (mutation.status !== QueueStatus.AUTH_ERROR) continue;
      mutation.status = QueueStatus.PENDING;
      mutation.retryCount = 0;
      mutation.processedAt = undefined;
      revived++;
    }

    if (revived > 0) {
      this.saveQueue(queue);
      logger.info(
        `🔓 Queue: Revived ${revived} auth-parked mutation(s) for replay`,
      );
    }

    return revived;
  }

  invalidateCache(): void {
    this.cache = null;
    this.idSets.clear();
    this.refused = null;
    this.sending.clear();
    this.currentUserId = undefined;
    // A pending-write badge reads through the cache; it must re-read now.
    this.notifyListeners();
    if (__DEV__) {
      logger.debug('🔄 Queue: Cache invalidated');
    }
  }
}

export const queueStore = new QueueStore();
