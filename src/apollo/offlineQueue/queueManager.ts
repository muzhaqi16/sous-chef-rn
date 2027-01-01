import { getApolloClient, requireApolloClient } from '#apollo/clientRegistry';
import type { OperationVariables, TypedDocumentNode } from '@apollo/client';
import { signedInUserId } from '#store/accessors';
import { phoneOwnsRows } from '#store/deviceProfile';
import {
  isApiUnavailable,
  isDeviceOnline,
  isTokenRefreshDeferred,
  settleDeferredTokenRefresh,
} from '#store/networkAccessors';
import { liveSessionUserId, sessionAccessToken } from '#store/sessionAccessors';
import { queueStore } from './queueStore';
import type {
  NarrowedEntry,
  QueuedMutation,
  ProcessingResult,
  QueueConfig,
  QueueError,
  WriteFaults,
} from './types';
import {
  QueueCapacityError,
  queueFullError,
  QueueStatus,
  type FailedMutationInfo,
  type FailureHandler,
  type MergedRowKeptHandler,
  type RowAdoption,
} from './types';
import { goingOutAs, heldAsSent, prepareReplay } from './prepareReplay';
import type { FeedApplied } from '#apollo/feed/types';
import { lastCleanAnswerAt } from './serverAnswers';
import {
  followUpOf,
  narrowToPlaces,
  narrowToRefusedRows,
  overwritesMergedQuantity,
  reconcileReplaySuccess,
  reportMergedRow,
  settleConvergedReplay,
  settleGoneReplay,
} from './queueReplayReconcilers';
import {
  batchNamesOf,
  deletesItsSubject,
  dependencyIdsOf,
  holdsBack,
  inputOnSurvivingRow,
  localWriteOf,
  mentionsId,
  pendingWriteOf,
  queuedSubject,
  restatedVersions,
  statedVersions,
  subjectTypeOf,
  withoutSubjects,
} from './queuedSubject';
import { proactiveTokenRefresh } from '../links/refreshToken';
import { LogoutCleanup } from '../logoutCleanup';
import { refreshUnitVocabulary } from './refreshUnitVocabulary';
import { errorService } from '#services/errorService';
import {
  classifyError,
  calculateRetryDelay,
  classifyReplayResult,
  isClientFault,
  leavesKeyUnspent,
  ReplayRejectedError,
  ReplayNotPreparedError,
  BatchRowDeferredError,
  BatchRowRefusedError,
  refusedBatchRowCode,
  refusedRowsOf,
  transientBatchRowCode,
} from './queueErrorPolicy';
import {
  extractMutationPayload,
  isErrorTypename,
  validationFieldName,
} from '#apollo/utils/mutationPayload';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { logger } from '#utils/environment';
import { TimeoutError } from '#utils/errors/timeoutError';
import { withinMs } from '#utils/withinMs';
import { sleep } from '#utils/backoff';
import { Telemetry } from '#services/telemetry';
import { registerSessionTeardown } from '#store/sessionTeardown';
import { generateId } from '#utils/generateId';
import { isRecord } from '#utils/isRecord';
import { returnedVersionOf, versionOf } from '#apollo/utils/returnedVersion';
import { withJitter } from '#apollo/utils/rateLimit';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';
import type { PendingWrite } from '#replica/pendingWrite';
import { replicaNow } from '#replica/replicaClock';
import {
  conflictOutcome,
  readServerRow,
} from '#apollo/pendingWrites/conflictRead';
import type { Typename } from '#apollo/utils/entityKey';

const DEFAULT_CONFIG: QueueConfig = {
  retryDelayMs: 1000,
  processingTimeoutMs: 30000,
};

const TIMED_OUT = Symbol('timedOut');

/**
 * How long a write may keep meeting a server fault. The API masks what tells a
 * crash on one input from an outage, so a write that always crashes is known
 * only by outlasting one.
 */
const MAX_WRITE_FAULTS = 5;
const MIN_FAULT_SPAN_MS = 60 * 60 * 1000;
/** A row busier than this while resending is the person's to decide. */
const MAX_CONFLICT_RESENDS = 2;

/** Whether the server reads the two as one input: each goes out as JSON. */
const isSameInput = (
  one: OperationVariables | undefined,
  other: OperationVariables | undefined,
): boolean => JSON.stringify(one) === JSON.stringify(other);

/** The entry a write becomes once only what is left of it goes. */
const narrowedTo = (
  entry: QueuedMutation,
  { mutation = entry.mutation, ...rest }: NarrowedEntry,
): QueuedMutation => ({
  ...entry,
  ...rest,
  mutation,
  operationName: operationNameOf(mutation),
});

/** What `replayed` left to send, as a write that never went out, in its place. */
const followUpEntry = (
  replayed: QueuedMutation,
  left: NarrowedEntry,
): QueuedMutation => {
  const now = Date.now();
  return {
    ...narrowedTo(replayed, left),
    id: generateId(),
    status: QueueStatus.PENDING,
    agedFrom: now,
    updatedAt: now,
    retryCount: 0,
    sent: undefined,
    lastError: undefined,
    faults: undefined,
    overwrites: undefined,
    conflictResends: undefined,
  };
};

/** The refused entry that holds a row `ids` names, if one does. */
type HolderOf = (ids: readonly string[]) => string | undefined;

/** The write whose answer moved others, and whose queue they are in. */
type WriteAt = Pick<QueuedMutation, 'id' | 'userId'>;

const withFault = (faults: WriteFaults | undefined): WriteFaults => {
  const now = Date.now();
  return {
    count: (faults?.count ?? 0) + 1,
    firstAt: faults?.firstAt ?? now,
    lastAt: now,
  };
};

const outlastedAnOutage = (faults: WriteFaults): boolean =>
  faults.count >= MAX_WRITE_FAULTS &&
  faults.lastAt - faults.firstAt >= MIN_FAULT_SPAN_MS;

/** What emptied the queue: a replay pass, or a pull confirming its last writes. */
export type DrainedBy = 'replay' | 'pull';

/** The fields a replay reads off whichever union member the server returned. */
interface ReplayPayload {
  __typename?: string;
  code?: string;
  disposition?: string;
  message?: string;
  // `NotFoundError.resource`: without it a refusal over a merged-away Unit is
  // indistinguishable from one over the record itself.
  resource?: string;
}

/** What a replay sent, and what the server answered it. */
interface ReplayAnswer {
  variables: OperationVariables;
  /** Each row it changes, by the version it was sent at. */
  moved: Map<string, number | undefined>;
  sentAt: number;
  data: Record<string, unknown> | null | undefined;
  payload: ReplayPayload | null | undefined;
}

/**
 * Replays offline-queued mutations for the signed-in user: auth-aware,
 * user-scoped, dependency-ordered, with bounded retries.
 */
export class QueueManager {
  private config: QueueConfig;
  private isProcessing = false;
  private processingPromise: Promise<void> | null = null;
  private failureHandler: FailureHandler | null = null;
  private mergedRowKeptHandler: MergedRowKeptHandler | null = null;
  private drainedHandler: ((by: DrainedBy) => void) | null = null;
  private drainTimer: ReturnType<typeof setTimeout> | null = null;
  /** Epoch ms `drainTimer` fires at. */
  private drainDueAt = 0;
  /** Epoch ms before which no drain replays: a wait the API asked of the client. */
  private drainNotBefore = 0;
  /** The same for one operation, whose own budget is spent. */
  private operationNotBefore = new Map<string, number>();
  /** Whether this drain has already re-fetched the unit vocabulary. */
  private hasRefreshedUnits = false;
  /** Writes became replayable while a pass that did not list them ran. */
  private rerunAfterPass = false;
  /** Entries that have already spent their one re-resolution attempt. */
  private staleReferenceRetried = new Set<string>();
  /** Variables a replay rewrote this drain, for entries read before it ran. */
  private rewrittenThisDrain = new Map<string, OperationVariables>();
  /** Entries an adoption dropped or withdrew this drain, still in its snapshot. */
  private settledByAdoption = new Set<string>();
  /** What the last replay left to send, which this drain sends next. */
  private followUps: QueuedMutation[] = [];

  constructor(config: Partial<QueueConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /** Invoked when a mutation permanently fails after exhausting retries. */
  setFailureHandler(handler: FailureHandler): void {
    this.failureHandler = handler;
  }

  /** Invoked when a row the person made merged into one that stays as it was. */
  setMergedRowKeptHandler(handler: MergedRowKeptHandler): void {
    this.mergedRowKeptHandler = handler;
  }

  /** Invoked when a pass or a pull leaves nothing pending for the user. */
  setDrainedHandler(handler: (by: DrainedBy) => void): void {
    this.drainedHandler = handler;
  }

  async processQueue(): Promise<void> {
    // `queueLink` drains after every successful response, so only branches
    // that MEAN something log at `warn` or above, and silence reads as a
    // healthy idle queue; volume rides the counters.
    Telemetry.debug('Queue drain invoked');

    if (this.isProcessing) {
      logger.debug('⏳ Queue: Already processing, waiting...');
      Telemetry.increment('offline_queue_drain_skipped_total', 1, {
        reason: 'already_processing',
      });
      Telemetry.debug('Queue drain skipped: already processing');
      return this.processingPromise ?? Promise.resolve();
    }

    const userId = liveSessionUserId();

    if (!userId) {
      logger.info('⚠️ Queue: No authenticated user, skipping processing');
      // Counted, not just logged: `logger` is console-only and console is
      // stripped from release builds, so this skip is invisible on a device
      // otherwise. `reason` is a fixed small set, so cardinality stays bounded.
      // Every signed-out launch lands here several times: an idle state, so it
      // logs below production's `warn` floor and the counter carries it.
      Telemetry.increment('offline_queue_drain_skipped_total', 1, {
        reason: 'no_authenticated_user',
      });
      Telemetry.debug('Queue drain skipped: no authenticated user');
      return;
    }

    // The account's copy of the rows comes with its feed, once the phone's own
    // are handed over: a replay's answer has nowhere to land until then.
    if (phoneOwnsRows()) {
      Telemetry.increment('offline_queue_drain_skipped_total', 1, {
        reason: 'device_upload',
      });
      return;
    }

    // Don't replay when the server is unreachable (device offline OR the API
    // reachability breaker is open) — replays would just fail and re-trip it.
    if (isApiUnavailable()) {
      logger.debug('📴 Queue: Server unreachable, skipping processing');
      Telemetry.increment('offline_queue_drain_skipped_total', 1, {
        reason: 'api_unavailable',
      });
      Telemetry.warn('Queue drain skipped: API unavailable', {
        is_online: isDeviceOnline(),
      });
      return;
    }

    // Every trigger lands here, so one check holds them all; the wake-up drain
    // is the only one that runs once the window has passed.
    const holdMs = this.drainHoldMs();
    if (holdMs > 0) {
      Telemetry.increment('offline_queue_drain_skipped_total', 1, {
        reason: 'rate_limited',
      });
      this.requestDrain(holdMs);
      return;
    }

    logger.info(`🔄 Queue: Starting processing for user ${userId}`);

    Telemetry.increment('offline_queue_drain_started_total', 1);

    Telemetry.debug('Queue drain started');

    this.isProcessing = true;
    this.processingPromise = this._processQueueInternal(userId);

    try {
      await this.processingPromise;
    } finally {
      this.isProcessing = false;
      this.processingPromise = null;
    }

    // Writes revived mid-pass were not in the list this pass took.
    if (this.rerunAfterPass) {
      this.rerunAfterPass = false;
      await this.processQueue();
    }
  }

  /**
   * Replays in insertion order, holding back only a write whose subject OR
   * parent an undelivered entry minted. A transport-class deferral pauses the
   * pass; a row-scoped one (DEADLOCK) holds that entry and its dependents.
   */
  private async _processQueueInternal(userId: string): Promise<void> {
    const hasValidToken = await this.validateTokenBeforeReplay();
    if (!hasValidToken) {
      logger.error('❌ Queue: Token validation failed, cannot process');
      return;
    }

    // Per-drain, not per-entry: a backlog of writes naming the same retired
    // unit draws one refresh between them, and an entry gets one re-resolution.
    this.hasRefreshedUnits = false;
    this.staleReferenceRetried.clear();
    this.rewrittenThisDrain.clear();
    this.settledByAdoption.clear();
    this.followUps = [];

    // Recover entries a killed process left mid-replay: drains are serialized
    // by isProcessing, so any PROCESSING entry visible here is stranded debris,
    // not live work. Reset to PENDING so this drain picks them up.
    queueStore.resetProcessingToPending(userId);

    // Never replay past the server's idempotency-dedup horizon: the dedup
    // record is pruned by then, so a replay would double-apply instead of
    // converging. An expired entry is withdrawn.
    for (const expired of queueStore.expireStalePending(userId)) {
      this.invokeFailureHandler(expired, expired.lastError);
    }

    this.reconcileDiscardedEntries();

    const mutations = queueStore.getPendingMutationsForUser(userId);

    // Queue health at drain time: depth, and how long the oldest entry has
    // been waiting. A growing age across drains means changes aren't syncing.
    Telemetry.gauge('offline_queue_depth', mutations.length);
    if (mutations.length === 0) {
      logger.info('✅ Queue: No pending mutations');
      Telemetry.debug('Queue drain found no pending mutations');
      return;
    }
    Telemetry.gauge(
      'offline_queue_oldest_age_ms',
      Date.now() - Math.min(...mutations.map(m => m.createdAt)),
    );
    if (mutations.every(held => this.drainHoldMs(held.operationName) > 0)) {
      this.requestDrainWhenHoldsEnd(mutations);
      return;
    }

    // The one drain outcome worth a production log line.
    Telemetry.warn('Queue drain replaying pending mutations', {
      count: mutations.length,
    });

    logger.info(`📊 Queue: Found ${mutations.length} pending mutations`);
    const drainStartedAt = performance.now();

    let succeeded = 0;
    let failed = 0;
    // Ids of entries undelivered this drain: only entries touching one wait, so
    // a create→update chain keeps its order without blocking unrelated
    // entities. A write parked for re-auth holds its dependents too, as does
    // one still on its way, which the reset above left alone.
    const blockedIds = new Set<string>(
      [QueueStatus.AUTH_ERROR, QueueStatus.PROCESSING]
        .flatMap(status => queueStore.getMutationsForUser(userId, status))
        .flatMap(held => this.orderedRowsOf(held)),
    );
    let refusedRows = queueStore.getRefusedRows(userId);
    const toSend = [...mutations];
    for (let queued = toSend.shift(); queued; queued = toSend.shift()) {
      // An adoption earlier in this drain settled it (a dropped removal, a
      // withdrawn overwrite); the snapshot still lists it.
      if (this.settledByAdoption.has(queued.id)) continue;

      // Stop replaying the moment the server becomes unreachable — the rest
      // of the queue stays PENDING for the next drain.
      if (isApiUnavailable()) {
        logger.info('📴 Queue: Server became unreachable, pausing');
        break;
      }

      if (signedInUserId() !== userId) {
        logger.info('🙅 Queue: Signed-in user changed mid-drain, stopping');
        break;
      }

      // An earlier replay may have moved this write onto the version it
      // returned, or onto the row a merged create survives as.
      const variables = this.rewrittenThisDrain.get(queued.id);
      const current = variables ? { ...queued, variables } : queued;
      const mutation = this.withoutHeld(current, refusedRows);
      if (mutation !== current) {
        refusedRows = queueStore.getRefusedRows(userId);
      }
      if (!mutation) continue;

      const rowIds = this.orderedRowsOf(mutation);
      const dependencyIds = dependencyIdsOf(mutation);
      if (
        this.drainHoldMs(mutation.operationName) > 0 ||
        [...rowIds, ...dependencyIds].some(id => blockedIds.has(id))
      ) {
        // Its operation's budget is spent, or it depends on an entry that has
        // not landed; blocked itself, so anything downstream of IT waits too.
        for (const id of rowIds) blockedIds.add(id);
        logger.info(
          `⏭️ Queue: ${mutation.id} waits for its operation or a dependency`,
        );
        continue;
      }

      try {
        const result = await this.processMutation(mutation);
        toSend.unshift(...this.followUps.splice(0));
        if (result.success) succeeded++;
        else failed++;

        if (result.deferred && result.deferralScope === 'transport') {
          // The API's own state, not this entry's: every later entry would
          // meet it too, and each attempt costs a retry cycle.
          logger.info('🕓 Queue: server-side deferral, pausing the drain');
          break;
        }

        // A park or a withdrawal leaves the server without the row a child
        // names, so the child is withdrawn rather than delayed.
        if (!result.success) {
          refusedRows = queueStore.getRefusedRows(userId);
          // Read again: one refused for good raises no version any more.
          for (const id of this.orderedRowsOf(mutation)) {
            if (!refusedRows.has(id)) blockedIds.add(id);
          }
          logger.info(
            '🕓 Queue: Mutation did not land, holding its dependents',
          );
        }
      } catch (error) {
        failed++;
        logger.error('Queue: Unexpected error processing mutation:', error);
      }
    }

    logger.info(
      `📦 Queue: Drain complete — ${succeeded} succeeded, ${failed} failed`,
    );
    Telemetry.histogram(
      'offline_queue_drain_ms',
      performance.now() - drainStartedAt,
    );
    const left = queueStore.getPendingMutationsForUser(userId);
    if (left.length === 0) this.drainedHandler?.('replay');
    else this.requestDrainWhenHoldsEnd(left);
  }

  private async processMutation(
    mutation: QueuedMutation,
  ): Promise<ProcessingResult> {
    const mutationId = mutation.id;
    const isResend = heldAsSent(mutation) !== undefined;
    let sending = mutation;

    try {
      const variables = await this.replayVariables(mutation);
      // Saved before it goes, so whatever ends this attempt unanswered, the
      // next one sends the same input under the key.
      sending = goingOutAs(mutation, variables);
      queueStore.updateMutation(mutationId, {
        status: QueueStatus.PROCESSING,
        ...(sending.sent && { sent: sending.sent }),
      });

      logger.info(
        `⚡ Queue: Processing ${mutation.operationName} (${mutationId})`,
      );

      const result = await this.executeWithTimeout(sending, variables);

      logger.info(`✅ Queue: Mutation ${mutationId} processed successfully`);

      return {
        success: true,
        mutationId,
        serverResponse: result,
      };
    } catch (error) {
      logger.error(
        `❌ Queue: Mutation ${mutationId} failed:`,
        error instanceof Error ? error.message : String(error),
      );
      const restated = isResend
        ? await this.restatedAfter(sending, error)
        : null;
      if (restated) return await this.processMutation(restated);
      return await this.handleMutationError(
        leavesKeyUnspent(error) ? this.withKeyUnspent(sending) : sending,
        error,
      );
    }
  }

  /** What a write replays with, restated by what the device knows better now. */
  private async replayVariables(
    mutation: QueuedMutation,
  ): Promise<OperationVariables> {
    try {
      return await prepareReplay(mutation, {
        unitsRefreshed: this.staleReferenceRetried.has(mutation.id),
      });
    } catch (error) {
      // This device's state, not a verdict: a bare Error classifies as a
      // refusal and withdraws the write.
      throw new ReplayNotPreparedError(mutation.operationName, error);
    }
  }

  /** The write with nothing held under its key, so its next send is restated. */
  private withKeyUnspent(mutation: QueuedMutation): QueuedMutation {
    if (!mutation.sent) return mutation;
    queueStore.updateMutation(mutation.id, { sent: undefined });
    return { ...mutation, sent: undefined };
  }

  /**
   * What goes again of a write resent as it went out and refused, whole or in
   * its failed rows: null where the device would send the same again or can't
   * tell, or where the refusal has a recovery of its own.
   */
  private async restatedAfter(
    resent: QueuedMutation,
    error: unknown,
  ): Promise<QueuedMutation | null> {
    const pendingWrites = pendingWritesOf(requireApolloClient().cache);
    const { type } = classifyError(error);
    const recoversItself =
      type === 'conflict'
        ? pendingWrites.conflictOf(resent.operationName) !== undefined
        : type !== 'unknown';
    if (recoversItself) return null;
    if (error instanceof BatchRowRefusedError) {
      const { narrowed, rowsAsSent } = error;
      if (!narrowed) return null;
      const input = await this.restatedInput(narrowed);
      if (!input || isSameInput(input, rowsAsSent)) return null;
      // Still to send, so its rows show until it lands.
      this.reopenNarrowed(narrowed);
      return narrowed;
    }
    if (!leavesKeyUnspent(error)) return null;
    const unsent = this.withKeyUnspent(resent);
    const input = await this.restatedInput(unsent);
    return !input || isSameInput(input, heldAsSent(resent)) ? null : unsent;
  }

  /** Null where the device can't build it: the refusal then stands. */
  private restatedInput(
    mutation: QueuedMutation,
  ): Promise<OperationVariables | null> {
    return this.replayVariables(mutation).catch(() => null);
  }

  /** Shows what is left of a write, under the later ones, as the queue sends it. */
  private reopenNarrowed(narrowed: QueuedMutation): void {
    pendingWritesOf(requireApolloClient().cache).reopen(
      pendingWriteOf(narrowed),
      queueStore.getSendOrder(),
    );
  }

  /** The other writes still to land, as the person made them since or before. */
  private waitingBeside({ pendingWrite }: QueuedMutation): PendingWrite[] {
    return pendingWritesOf(requireApolloClient().cache)
      .pending()
      .filter(({ id }) => id !== pendingWrite?.id);
  }

  /** Replays a queued write as the canonical mutation it was queued as. */
  private async executeMutation(
    mutation: QueuedMutation,
    variables: OperationVariables,
  ): Promise<Record<string, unknown> | undefined> {
    const client = requireApolloClient();
    const writeId = mutation.pendingWrite?.id;
    // Each row moves from the version it sent, or by one with none.
    const moved = new Map<string, number | undefined>([
      ...[
        ...queuedSubject(mutation).subjectIds,
        ...this.raisedBy(mutation),
      ].map((id): [string, undefined] => [id, undefined]),
      ...statedVersions({ ...mutation, variables }),
    ]);

    logger.info(`🔄 Queue: Replaying ${mutation.operationName}`);

    // Apollo 4.2's signatures reject a manually-passed generic, so the
    // structural payload type arrives on the document.
    const typedMutation: TypedDocumentNode<
      Record<string, unknown>,
      OperationVariables
    > = mutation.mutation;
    // Masking applies only to what `mutate` returns; `update` sees the fields
    // inside fragment spreads, which the reconcilers read.
    let unmaskedData: Record<string, unknown> | null | undefined;
    const sentAt = replicaNow();
    const result = await client.mutate({
      mutation: typedMutation,
      variables,
      ...(writeId && pendingWritesOf(client.cache).sendPolicyOf(writeId)),
      context: {
        ...mutation.context,
        skipQueueLink: true,
        pendingWriteId: mutation.pendingWrite?.id,
      },
      update: (_cache, { data }) => {
        unmaskedData = data;
      },
    });

    // The mutation field name varies per queued operation, so the payload is
    // only knowable structurally; shares the foreground path's reader.
    const data = unmaskedData ?? result.data;
    const payload: ReplayPayload | null | undefined =
      extractMutationPayload(data);

    // Apollo resolves `{ data, error }` together when the mutation commits and
    // a field under it errors; a success payload is the server's verdict.
    const committed =
      payload?.__typename !== undefined && !isErrorTypename(payload.__typename);
    const refusal = committed ? undefined : result.error;
    if (refusal) throw refusal;

    // Stored together: an app closed between would send this again with the
    // writes its answer dropped gone, and follow that answer without them.
    queueStore.atOnce(() => {
      this.takeAnswer(mutation, { variables, moved, sentAt, data, payload });
      queueStore.updateMutation(mutation.id, {
        status: QueueStatus.SUCCESS,
        processedAt: Date.now(),
      });
    });
    // Kept a moment for reconciliation. Scheduled here, since an answer that
    // comes after the processing timeout settles the write too.
    setTimeout(() => queueStore.removeMutation(mutation.id), 5000);
    return result.data;
  }

  /** Settles the rows and the writes still waiting; throws what it refuses. */
  private takeAnswer(
    mutation: QueuedMutation,
    { variables, moved, sentAt, data, payload }: ReplayAnswer,
  ): void {
    // Under errorPolicy 'all' a server refusal RESOLVES as an error union
    // member instead of throwing; without this a rejected replay is marked
    // SUCCESS and dequeued while its rows still show the change.
    const outcome = classifyReplayResult(payload);
    if (outcome.status !== 'rejected') {
      this.rebasePending(mutation, moved, payload);
    }
    const pendingWriteId = mutation.pendingWrite?.id;
    const pendingWrites = pendingWritesOf(requireApolloClient().cache);
    if (outcome.status === 'converged') {
      // `AlreadyApplied`: an earlier send committed this op and its row is gone
      // or out of reach, so the root takes nothing. The resync after the drain
      // shows what the server holds. Dequeue as success.
      logger.info(
        `✅ Queue: ${mutation.operationName} already committed by an earlier attempt — dropping replay`,
      );
      settleConvergedReplay(mutation.operationName, variables);
      if (pendingWriteId) pendingWrites.drop(pendingWriteId);
      return;
    }
    if (
      outcome.status === 'rejected' &&
      outcome.typename === 'NotFoundError' &&
      settleGoneReplay(mutation.operationName, variables)
    ) {
      logger.info(
        `✅ Queue: ${mutation.operationName}'s subject is gone — settled locally`,
      );
      if (pendingWriteId) pendingWrites.drop(pendingWriteId);
      return;
    }
    if (outcome.status === 'rejected') {
      throw new ReplayRejectedError(
        outcome.typename,
        payload?.message ??
          `${mutation.operationName} was rejected by the server on replay`,
        payload?.code ?? null,
        payload?.resource ?? null,
        payload?.disposition,
        validationFieldName(data),
      );
    }

    // Decided before the later writes to its rows follow a merge below, as they
    // tell what the person asked for since.
    const waiting = this.waitingBeside(mutation);
    const left = followUpOf(mutation, data, waiting);
    // A replay runs with no `update` callback, so a server answer naming a
    // DIFFERENT row than the local write is settled here; the foreground path's
    // reconciliation returned when the call classified as `'queued'`.
    reconcileReplaySuccess(
      mutation.operationName,
      variables,
      data,
      adoption => this.adoptSurvivingRow(mutation, adoption),
      waiting,
    );
    if (pendingWriteId) pendingWrites.confirm(pendingWriteId, data, sentAt);
    if (left) this.keepFollowUp(mutation, left);

    // A resend under this key answers a failed element as it failed, so the
    // failed ones go on as a write of their own, under a key of its own.
    const refusedRowCode = refusedBatchRowCode(payload, {
      removal: deletesItsSubject(mutation),
    });
    const failedRowCode = refusedRowCode ?? transientBatchRowCode(payload);
    if (failedRowCode === null) return;
    const narrowed = narrowToRefusedRows(mutation, payload);
    if (narrowed) queueStore.narrow(mutation.id, narrowed);
    if (refusedRowCode !== null) {
      throw new BatchRowRefusedError(mutation.operationName, refusedRowCode, {
        narrowed: narrowed && narrowedTo(mutation, narrowed),
        rowsAsSent: narrowToRefusedRows({ ...mutation, variables }, payload)
          ?.variables,
        rows: refusedRowsOf(payload, queuedSubject(mutation).subjectIds),
      });
    }
    // Still to send, so its rows show until it lands.
    if (narrowed) this.reopenNarrowed(narrowedTo(mutation, narrowed));
    throw new BatchRowDeferredError(mutation.operationName, failedRowCode);
  }

  /**
   * Keeps what the answer left to send right behind the entry it is for, so it
   * goes before the later writes to its rows, in this drain or a killed app's
   * next. Its rows show until it lands.
   */
  private keepFollowUp(replayed: QueuedMutation, left: NarrowedEntry): void {
    const stored = queueStore.getMutation(replayed.id);
    if (!stored) return;
    const next = followUpEntry(replayed, left);
    queueStore.part(replayed.id, [stored, next]);
    this.reopenNarrowed(next);
    this.followUps.push(next);
  }

  private async handleMutationError(
    mutation: QueuedMutation,
    error: unknown,
  ): Promise<ProcessingResult> {
    const queueError = classifyError(error);
    if (isClientFault(error)) {
      errorService.reportError(error, {
        operation: `Queue replay of ${mutation.operationName}`,
      });
    }

    // Auth errors force ONE token refresh, then retry through the same bounded
    // counter as every other retryable error — re-validating the existing token
    // instead would loop forever on a revoked session.
    if (queueError.type === 'auth') {
      // Rotating during teardown re-arms the refresh it just cancelled;
      // `revivePendingAuthErrors` picks the entry up at the next sign-in.
      if (LogoutCleanup.isInLogoutProcess()) {
        logger.info(
          `🔒 Queue: ${mutation.id} parked — the session is ending, not expiring`,
        );
        queueStore.markMutationFailed(mutation.id, queueError);
        return { success: false, mutationId: mutation.id, error: queueError };
      }

      const newToken = await proactiveTokenRefresh();
      if (!newToken) {
        // Parked, not withdrawn: the server never saw this write, so nothing
        // about it was rejected. `revivePendingAuthErrors` puts it back in play
        // on the next sign-in; withdrawing here would destroy the local change.
        logger.error(
          `❌ Queue: Token refresh failed for ${mutation.id} — parked until re-auth`,
        );
        queueStore.markMutationFailed(mutation.id, queueError);
        Telemetry.increment('offline_queue_auth_parked_total', 1, {
          operation: mutation.operationName,
        });
        return { success: false, mutationId: mutation.id, error: queueError };
      }
      settleDeferredTokenRefresh();
      logger.info(`🔐 Queue: Token refreshed for ${mutation.id}, retrying`);
    }

    // A unit the write names was merged away: refresh the vocabulary and
    // re-send ONCE, as `prepareReplay` restates units by symbol. A second
    // refusal is real, so it falls through to revert-and-inform below.
    if (queueError.type === 'stale-reference') {
      if (this.staleReferenceRetried.has(mutation.id)) {
        logger.warn(
          `❌ Queue: ${mutation.id} still names a retired unit after re-resolution`,
        );
        queueError.retryable = false;
      } else {
        this.staleReferenceRetried.add(mutation.id);
        if (!this.hasRefreshedUnits) {
          this.hasRefreshedUnits = true;
          refreshUnitVocabulary();
        }
        logger.info(
          `♻️ Queue: ${mutation.id} names a retired unit, re-resolving and retrying`,
        );
      }
    }

    // A stale `version` applied nothing (`VERSION_CONFLICT`), but its row may
    // already hold the write, or have moved on elsewhere.
    if (queueError.type === 'conflict') {
      logger.warn(`❌ Queue: ${mutation.id} conflicts with the server's row`);
      Telemetry.increment('offline_queue_conflicts_total', 1, {
        operation: mutation.operationName,
      });
      const settled = await this.settleConflict(mutation, queueError);
      if (settled) return settled;
      queueError.retryable = false;
    }

    // Retryable errors (refreshed-auth, network, 5xx): bounded in-run retries
    if (queueError.retryable && mutation.retryCount < mutation.maxRetries) {
      logger.info(
        `🔄 Queue: Scheduling retry for ${mutation.id} (attempt ${
          mutation.retryCount + 1
        }/${mutation.maxRetries})`,
      );

      queueStore.incrementRetry(mutation.id);

      // Never sooner than the server asked: a send still running answers its
      // resend only once it ends.
      const delay = Math.max(
        calculateRetryDelay(mutation.retryCount, this.config.retryDelayMs),
        queueError.retryAfterMs ?? 0,
      );
      await sleep(delay);

      // Gate on `isApiUnavailable`, not bare `isOnline`: an open reachability
      // breaker (device online, API down) must defer rather than re-trip it.
      if (!isApiUnavailable()) {
        return await this.processMutation({
          ...mutation,
          retryCount: mutation.retryCount + 1,
        });
      }
    }

    // A transient error past the in-run retries stays PENDING, retryCount
    // reset, for the next drain; only `queueStore.expireStalePending`'s age
    // horizon bounds it.
    const faults = queueError.fault ? withFault(mutation.faults) : undefined;
    const givesUp =
      !!faults &&
      outlastedAnOutage(faults) &&
      lastCleanAnswerAt() > faults.firstAt;
    if (
      !givesUp &&
      (queueError.type === 'network' || queueError.type === 'server')
    ) {
      // A row's own verdict and an unbuildable replay are scoped to the row, as
      // is a fault met again while the server answers others. Every other
      // network/server verdict is the API's own state, which pauses the drain.
      const answeringOthers =
        !!mutation.faults && lastCleanAnswerAt() > mutation.faults.lastAt;
      const deferralScope =
        answeringOthers || queueError.entryScoped ? 'entry' : 'transport';
      queueStore.updateMutation(mutation.id, {
        status: QueueStatus.PENDING,
        retryCount: 0,
        ...(faults && { faults }),
      });
      if (queueError.retryAfterMs !== undefined) {
        this.holdDrain(
          queueError.retryAfterMs,
          queueError.entryScoped ? mutation.operationName : undefined,
        );
      }
      logger.info(
        `🕓 Queue: ${mutation.id} deferred (transient ${queueError.type}) — stays PENDING for next drain`,
      );
      return {
        success: false,
        deferred: true,
        deferralScope,
        mutationId: mutation.id,
        error: queueError,
      };
    }

    // Non-retryable (validation / client / 4xx / GraphQL) error, or an auth
    // error that exhausted its retries — `markMutationFailed` maps the latter
    // to AUTH_ERROR.
    queueStore.markMutationFailed(mutation.id, queueError);

    if (queueError.type === 'auth') {
      // Parked, not withdrawn (see the token-refresh path above): the local
      // change stands until `cleanupTerminal` ages the entry out.
      Telemetry.increment('offline_queue_auth_parked_total', 1, {
        operation: mutation.operationName,
      });
    } else {
      this.invokeFailureHandler(mutation, queueError);
      Telemetry.increment('offline_queue_permanent_failures_total', 1, {
        operation: mutation.operationName,
        error_type: queueError.type,
      });
    }

    return {
      success: false,
      mutationId: mutation.id,
      error: queueError,
    };
  }

  /**
   * Settles a stale write from the row as the server holds it, or returns
   * `undefined` when the person has to decide. A landed write's followers move
   * on as after any answer; a write sent again leaves them to meet the row
   * themselves, as what they changed has not been compared.
   */
  private async settleConflict(
    mutation: QueuedMutation,
    queueError: QueueError,
  ): Promise<ProcessingResult | undefined> {
    const client = requireApolloClient();
    const pendingWrites = pendingWritesOf(client.cache);
    const conflict = pendingWrites.conflictOf(mutation.operationName);
    const [entityId, ...otherSubjects] = queuedSubject(mutation).subjectIds;
    const write = mutation.pendingWrite;
    const resends = mutation.conflictResends ?? 0;
    if (
      !conflict ||
      !write ||
      !entityId ||
      otherSubjects.length > 0 ||
      resends >= MAX_CONFLICT_RESENDS
    ) {
      return undefined;
    }

    const row = await readServerRow(client, conflict, entityId);
    if (!row) {
      queueStore.updateMutation(mutation.id, {
        status: QueueStatus.PENDING,
        retryCount: 0,
      });
      return {
        success: false,
        deferred: true,
        deferralScope: 'entry',
        mutationId: mutation.id,
        error: queueError,
      };
    }
    // The screen shows the server's row from here, whatever the outcome.
    pendingWrites.landRead({ ...row, __typename: conflict.typename });

    const compared = conflict.compared?.(row) ?? row;
    const outcome = mutation.overwrites
      ? 'merge'
      : conflictOutcome(
          conflict.changed(write.inputs, compared),
          write.inputs.baseline,
          compared,
        );
    if (outcome === 'clash') return undefined;

    const input: unknown = mutation.variables.input;
    if (outcome === 'landed') {
      this.rebasePending(mutation, new Map([[entityId, versionOf(input)]]), {
        ...row,
        converged: true,
      });
      pendingWrites.drop(write.id);
      queueStore.removeMutation(mutation.id);
      return { success: true, mutationId: mutation.id };
    }

    const variables = {
      ...mutation.variables,
      input: isRecord(input) ? { ...input, version: row.version } : input,
    };
    const conflictResends = resends + 1;
    queueStore.updateMutation(mutation.id, { variables, conflictResends });
    return await this.processMutation({
      ...mutation,
      variables,
      conflictResends,
    });
  }

  /**
   * What of a write goes now: what a refused entry holds of it follows that
   * entry, unsent and unreported, and is retried or discarded with it. One with
   * a retry of its own goes whole, as its answer settles each part.
   */
  private withoutHeld(
    mutation: QueuedMutation,
    refusedRows: ReadonlyMap<string, string>,
  ): QueuedMutation | undefined {
    if (localWriteOf(mutation.mutation)?.recoverable === false) return mutation;
    const held = this.heldRowsOf(mutation, refusedRows);
    const holderOf: HolderOf = ids =>
      ids.map(id => held.get(id)).find(id => id !== undefined);
    const heldBy = holderOf([
      ...this.getAllEntityIds(mutation),
      ...dependencyIdsOf(mutation),
    ]);
    if (!heldBy) return mutation;

    const parts = this.partedByHolder(mutation, holderOf);
    if (!parts) {
      this.followRefused(mutation, heldBy);
      return undefined;
    }
    queueStore.part(mutation.id, parts);
    this.rewrittenThisDrain.delete(mutation.id);
    const rest = parts.find(part => !part.heldBy);
    if (rest) this.reopenNarrowed(rest);
    this.dropPendingWrite(mutation);
    return rest;
  }

  /**
   * The rows a refused entry holds back from a write, each to that entry: those
   * a refused create was to make, and those of a write this one rests on
   * (`LocalWrite.restsOn`), refused since it was made. The latest holds a row.
   */
  private heldRowsOf(
    mutation: QueuedMutation,
    refusedRows: ReadonlyMap<string, string>,
  ): ReadonlyMap<string, string> {
    const bases = localWriteOf(mutation.mutation)?.restsOn?.map(
      operationNameOf,
    );
    if (!bases) return refusedRows;
    const held = queueStore
      .getMutationsForUser(mutation.userId, QueueStatus.REFUSED)
      .filter(
        refused =>
          bases.includes(refused.operationName) &&
          (refused.processedAt ?? 0) >= mutation.createdAt,
      )
      .flatMap(refused =>
        queuedSubject(refused).subjectIds.map((id): [string, string] => [
          id,
          refused.heldBy ?? refused.id,
        ]),
      );
    return new Map([...held, ...refusedRows]);
  }

  /**
   * A batch as one entry for each that holds some of its elements, and one for
   * the rest. Null where it stays whole: one entry holds all of it, or it went
   * out and its key stands for what it sent.
   */
  private partedByHolder(
    mutation: QueuedMutation,
    holderOf: HolderOf,
  ): QueuedMutation[] | null {
    const named = batchNamesOf(mutation);
    if (!named || holderOf(named.shared) || heldAsSent(mutation)) return null;
    const placesOf = new Map<string | undefined, Set<number>>();
    named.entries.forEach((ids, place) => {
      const holder = holderOf(ids);
      const places = placesOf.get(holder) ?? new Set();
      placesOf.set(holder, places.add(place));
    });
    if (placesOf.size < 2) return null;

    const parts: QueuedMutation[] = [];
    for (const [heldBy, places] of placesOf) {
      const narrowed = narrowToPlaces(mutation, places);
      if (!narrowed) return null;
      const part = narrowedTo(mutation, narrowed);
      parts.push(
        heldBy
          ? {
              ...part,
              id: generateId(),
              status: QueueStatus.REFUSED,
              processedAt: Date.now(),
              heldBy,
            }
          : part,
      );
    }
    return parts;
  }

  /** A write that needs what a refused one made goes with it, unsent and unreported. */
  private followRefused(mutation: QueuedMutation, heldBy: string): void {
    queueStore.markRefused(mutation.id, mutation.lastError, { heldBy });
    this.dropPendingWrite(mutation);
  }

  private dropPendingWrite({ pendingWrite }: QueuedMutation): void {
    if (pendingWrite) {
      pendingWritesOf(requireApolloClient().cache).drop(pendingWrite.id);
    }
  }

  /**
   * Moves the writes still queued on the rows this replay `moved`, each from
   * the version it sent (undefined with none), onto the version the server
   * returned, as they build on this one. Written to the queue, so a restart
   * mid-drain keeps it.
   */
  private rebasePending(
    replayed: QueuedMutation,
    moved: ReadonlyMap<string, number | undefined>,
    payload: unknown,
  ): void {
    const converged = isRecord(payload) && payload.converged === true;
    const raised = this.raisedBy(replayed);
    this.rewritePending(replayed, (input, { orderedBy, ...pending }) => {
      // The server picks the packages a stack's change draws on, so one held
      // behind the stack may have moved with it.
      const follows = orderedBy !== undefined && raised.includes(orderedBy);
      const next = restatedVersions(
        { ...pending, orderedBy, variables: { input } },
        (rowId, version) => {
          const returned =
            follows || moved.has(rowId)
              ? returnedVersionOf(payload, rowId)
              : undefined;
          if (returned === undefined) return version;
          // A write that sends no version (a usage, a restock) still moves the
          // row's by exactly one. A larger gap is another device's change, and
          // the writes built before it must still meet it as a conflict.
          const base = moved.get(rowId) ?? returned - 1;
          // A converged answer is the row as it stands, not as this write left
          // it, so past one step the same goes for one that sent its version.
          if (converged && returned !== base + 1) return version;
          return version === base ? returned : version;
        },
      );
      return next ?? input;
    });
  }

  /**
   * A row the server merged into another it held, maybe another member's, and
   * whose id it now refuses: a merged create, or a stack merged since its
   * delta was queued. A removal of that row is dropped: it would delete a row
   * the person never saw.
   */
  private adoptSurvivingRow(replayed: WriteAt, adoption: RowAdoption): void {
    const { mintedId, survivingId } = adoption;
    const onMinted = queueStore
      .getPendingMutationsForUser(replayed.userId)
      .map(stored => ({
        ...stored,
        variables: this.rewrittenThisDrain.get(stored.id) ?? stored.variables,
      }))
      .filter(
        pending =>
          pending.id !== replayed.id &&
          queuedSubject(pending).subjectIds.includes(mintedId),
      );
    const removals = onMinted.filter(pending => deletesItsSubject(pending));
    const overwrites = onMinted.filter(
      pending =>
        !deletesItsSubject(pending) && overwritesMergedQuantity(pending),
    );

    // The merged row may hold another member's line: a removal never follows
    // it. One naming other rows too keeps those and drops only this one.
    const dropped: QueuedMutation[] = [];
    for (const removal of removals) {
      const rest = withoutSubjects(removal, new Set([mintedId]));
      if (rest) {
        queueStore.updateMutation(removal.id, { variables: rest });
        this.rewrittenThisDrain.set(removal.id, rest);
        continue;
      }
      queueStore.removeMutation(removal.id);
      this.rewrittenThisDrain.delete(removal.id);
      dropped.push(removal);
    }
    // The minted row is already evicted; the survivor's type names the change.
    const unfollowed =
      adoption.unfollowed ?? (removals.length > 0 ? 'removal' : undefined);
    const survivingType =
      unfollowed || overwrites.length > 0
        ? this.typenamesById().get(survivingId) ?? adoption.entityType
        : undefined;
    if (unfollowed) {
      logger.info(
        `🔀 Queue: ${unfollowed} of ${mintedId} not followed, merged into ${survivingId}`,
      );
      this.mergedRowKeptHandler?.(survivingType ?? null, unfollowed);
    }
    for (const overwrite of overwrites) {
      this.withdrawAsConflict(overwrite, survivingType);
    }

    for (const { id } of [...dropped, ...overwrites]) {
      this.settledByAdoption.add(id);
    }
    this.rewritePending(replayed, (input, { id }) =>
      !this.settledByAdoption.has(id) && mentionsId(input, mintedId)
        ? inputOnSurvivingRow(input, adoption)
        : input,
    );
    pendingWritesOf(requireApolloClient().cache).followQueue(
      queueStore.getPendingWrites(),
    );
    logger.info(`🔀 Queue: writes for ${mintedId} now target ${survivingId}`);
  }

  /** Withdraws a pending write the server would take over a state it never saw. */
  private withdrawAsConflict(
    mutation: QueuedMutation,
    entityType: Typename | undefined,
  ): void {
    const queueError: QueueError = {
      type: 'conflict',
      message: `${mutation.operationName} would overwrite a merged entry`,
      code: ErrorCode.VersionConflict,
      timestamp: Date.now(),
      retryable: false,
    };
    queueStore.markMutationFailed(mutation.id, queueError);
    Telemetry.increment('offline_queue_conflicts_total', 1, {
      operation: mutation.operationName,
    });
    this.invokeFailureHandler(mutation, queueError, entityType);
  }

  /**
   * An answer online, followed as a replay's is. What waits on a row the server
   * merged goes to the row that survives; a removal or a quantity overwrite on
   * its way stays on the minted row, which refuses it. What the answer leaves to
   * send is queued, and what waits on its rows then waits behind it. False, with
   * nothing followed, once the session it was sent in has ended.
   */
  followAnswer(sent: QueuedMutation, data: unknown): boolean {
    if (queueStore.getCurrentUserId() !== sent.userId) return false;
    try {
      this.followLanded(sent, data);
    } catch (error) {
      // The server has the write, so its sender still hears the answer.
      errorService.reportError(error, {
        operation: `Follow the answer to ${sent.operationName}`,
      });
    }
    return true;
  }

  private followLanded(sent: QueuedMutation, data: unknown): void {
    const waiting = this.waitingBeside(sent);
    const left = followUpOf(sent, data, waiting);
    const adopt = (adoption: RowAdoption) => {
      this.adoptSurvivingRow(sent, adoption);
      pendingWritesOf(requireApolloClient().cache).followMerge(
        adoption,
        write =>
          !deletesItsSubject({ mutation: write.document }) &&
          !overwritesMergedQuantity(write),
      );
    };
    reportMergedRow(sent.operationName, sent.variables, data, adopt, waiting);
    if (left) this.queueFollowUp(followUpEntry(sent, left));
  }

  private queueFollowUp(next: QueuedMutation): void {
    try {
      queueStore.addMutation(next);
    } catch (error) {
      if (!(error instanceof QueueCapacityError)) throw error;
      this.withdrawUnqueueableWrite(next, queueFullError());
      return;
    }
    this.reopenNarrowed(next);
  }

  /**
   * Settles a waiting write a pull confirmed reached its one row. A write being
   * sent is left to its answer, and any other replays and converges, so the
   * worst a miss costs is a send.
   */
  settleFromFeed(applied: readonly FeedApplied[]): void {
    const userId = queueStore.getCurrentUserId();
    if (!userId) return;
    const confirmed = new Map(applied.map(row => [row.operationId, row]));
    const pendingWrites = pendingWritesOf(requireApolloClient().cache);
    let settledAny = false;
    for (const entry of queueStore.getPendingMutationsForUser(userId)) {
      const write = entry.pendingWrite;
      const row = write && confirmed.get(write.id);
      const { subjectIds } = queuedSubject(entry);
      if (
        !write ||
        !row ||
        !pendingWrites.settlesFromFeed(entry.operationName) ||
        subjectIds.length !== 1 ||
        subjectIds[0] !== row.entityId
      ) {
        continue;
      }
      // As a replay's answer would: the writes built on it move with it.
      this.rebasePending(
        entry,
        new Map([[row.entityId, versionOf(entry.variables.input)]]),
        { id: row.entityId, version: row.version },
      );
      pendingWrites.drop(write.id);
      queueStore.removeMutation(entry.id);
      settledAny = true;
      logger.info(`✅ Queue: ${entry.operationName} confirmed by a pull`);
    }
    // A running pass reports its own end, and an empty drain reports nothing.
    if (
      settledAny &&
      !this.isProcessing &&
      queueStore.getPendingMutationsForUser(userId).length === 0
    ) {
      this.drainedHandler?.('pull');
    }
  }

  /** Rewrites the input of each other pending write; the same input leaves it. */
  private rewritePending(
    replayed: WriteAt,
    rewrite: (
      input: Record<string, unknown>,
      pending: QueuedMutation,
    ) => Record<string, unknown>,
  ): void {
    for (const stored of queueStore.getPendingMutationsForUser(
      replayed.userId,
    )) {
      const pending = {
        ...stored,
        variables: this.rewrittenThisDrain.get(stored.id) ?? stored.variables,
      };
      const input: unknown = pending.variables.input;
      if (pending.id === replayed.id || !isRecord(input)) continue;
      const next = rewrite(input, pending);
      if (next !== input) {
        const variables = { ...pending.variables, input: next };
        queueStore.updateMutation(pending.id, { variables });
        this.rewrittenThisDrain.set(pending.id, variables);
      }
    }
  }

  private async validateTokenBeforeReplay(): Promise<boolean> {
    if (!sessionAccessToken()) {
      logger.info('⚠️ Queue: No access token available');
      return false;
    }

    if (isTokenRefreshDeferred()) {
      logger.info(
        '🔄 Queue: Deferred token refresh pending, attempting refresh before replay',
      );
      const newToken = await proactiveTokenRefresh();
      if (newToken) {
        settleDeferredTokenRefresh();
        return true;
      }
      logger.error(
        '❌ Queue: Deferred token refresh failed, aborting queue processing',
      );
      return false;
    }

    // No deferred refresh: the auth link handles an expired token on the wire.
    return true;
  }

  /** The entity a queued write creates or changes: the failure handler's evict target. */
  private getEntityId(mutation: QueuedMutation): string | null {
    return queuedSubject(mutation).subjectIds[0] ?? null;
  }

  /**
   * The entity a failed mutation targets, for the failure handler's evict. The
   * hook wrote it as `TypeName:<clientId>` before firing, and client ids are
   * unique cuids, so the cache key yields the typename.
   */
  private extractEntityInfo(mutation: QueuedMutation): {
    entityType: Typename | null;
    entityId: string | null;
  } {
    const entityId = this.getEntityId(mutation);
    if (!entityId) return { entityType: null, entityId: null };
    return {
      entityType: this.typenamesById().get(entityId) ?? null,
      entityId,
    };
  }

  /** Every entity a queued write changes, one per row of a batch, and its order. */
  private getAllEntityIds(mutation: QueuedMutation): string[] {
    return holdsBack(mutation);
  }

  /** The rows whose versions its change raises, named by it or not. */
  private raisedBy({ pendingWrite }: QueuedMutation): readonly string[] {
    return pendingWrite
      ? pendingWritesOf(requireApolloClient().cache).raisedBy(pendingWrite.id)
      : [];
  }

  /** The rows it goes in order on: a write sharing one waits for the other. */
  private orderedRowsOf(mutation: QueuedMutation): string[] {
    const { pendingWrite } = mutation;
    return [
      ...this.getAllEntityIds(mutation),
      ...(pendingWrite
        ? pendingWritesOf(requireApolloClient().cache).orderedOn(
            pendingWrite.id,
          )
        : []),
    ];
  }

  /**
   * `InMemoryCache.extract()` returns the entity map keyed by `TypeName:id`;
   * the generic ApolloCache type erases that to `unknown`.
   */
  private extractCacheSnapshot(): Record<string, unknown> {
    const snapshot = requireApolloClient().cache.extract();
    return isRecord(snapshot) ? snapshot : {};
  }

  /**
   * The cache's `TypeName:id` keys indexed by id. Client ids are globally
   * unique cuids and typenames hold no colon, so the first colon splits them.
   */
  private typenamesById(): Map<string, Typename> {
    const index = new Map<string, Typename>();
    for (const key of Object.keys(this.extractCacheSnapshot())) {
      const colon = key.indexOf(':');
      if (colon <= 0) continue;
      // The cache keys a record by the `__typename` the server answered.
      index.set(key.slice(colon + 1), key.slice(0, colon) as Typename);
    }
    return index;
  }

  /**
   * Ages out terminal entries. Runs BEFORE the empty-queue early return, or a
   * queue of only terminal ones is never cleaned. Only AUTH_ERROR needs
   * withdrawing: SUCCESS replayed, and FAILED was withdrawn when refused.
   */
  private reconcileDiscardedEntries(): void {
    for (const discarded of queueStore.cleanupTerminal()) {
      if (discarded.status !== QueueStatus.AUTH_ERROR) continue;
      this.invokeFailureHandler(
        discarded,
        discarded.lastError ?? {
          type: 'auth',
          message: 'Queued change expired without ever being authenticated',
          timestamp: Date.now(),
          retryable: false,
        },
      );
    }
  }

  /**
   * A local-first write the queue had no room for: its rows go back and the
   * change is kept for the person, who can send it once the queue empties.
   */
  withdrawUnqueueableWrite(mutation: QueuedMutation, error: QueueError): void {
    queueStore.addMutation({ ...mutation, status: QueueStatus.REFUSED });
    this.invokeFailureHandler(mutation, error);
  }

  /** `knownType` names an entity the cache does not hold, such as a merged-away row. */
  private invokeFailureHandler(
    mutation: QueuedMutation,
    error: QueueError,
    knownType?: Typename,
  ): void {
    if (!this.failureHandler) {
      logger.debug(
        `Queue: No failure handler registered for failed mutation ${mutation.id}`,
      );
      return;
    }

    const extracted = this.extractEntityInfo(mutation);
    const { entityId } = extracted;
    const entityType = extracted.entityType ?? knownType ?? null;

    const info: FailedMutationInfo = {
      mutationId: mutation.id,
      operationName: mutation.operationName,
      entityType,
      entityId,
      subjectType: subjectTypeOf(mutation),
      variables: mutation.variables,
      pendingWriteId: mutation.pendingWrite?.id,
      error,
    };

    try {
      this.failureHandler(info);
    } catch (handlerError) {
      logger.error('Queue: Failure handler threw an error:', handlerError);
    }
  }

  private async executeWithTimeout(
    mutation: QueuedMutation,
    variables: OperationVariables,
  ): Promise<Record<string, unknown> | undefined> {
    const ms = this.config.processingTimeoutMs;
    const result = await withinMs(
      this.executeMutation(mutation, variables),
      ms,
      TIMED_OUT,
    );
    if (result === TIMED_OUT) throw new TimeoutError('Operation timed out', ms);
    return result;
  }

  /**
   * Resolves once nothing is in flight or scheduled. It DRAINS rather than
   * observes: a scheduled drain has no `processingPromise`, so an observer
   * reads "idle" in `requestDrain`'s debounce and refetches over unsent writes.
   */
  async whenIdle(): Promise<void> {
    const cancelledDrain = this.drainTimer !== null;
    const joinedPass = this.isProcessing;
    this.cancelPendingDrain();
    // No-ops when offline, empty or already draining — and when it is already
    // draining it hands back that same promise, which is what we want to await.
    await this.processQueue().catch(() => {});
    await this.processingPromise?.catch(() => {});
    // A drain scheduled during the pass we joined was for entries that pass
    // never snapshotted; cancelling it without a replacement strands them.
    if (cancelledDrain && joinedPass) await this.processQueue().catch(() => {});
  }

  /**
   * A new access token for the signed-in user. A write parked for re-auth is
   * replayable again, and a restored or rotated session never signs in to say so.
   */
  onSessionToken(userId: string): void {
    // A session that began without a sign-in through `authService` (restored
    // storage, an injected session) still owns its queue: without this its
    // pending writes are never restored, as `getPendingWrites` reads this user.
    const queueUser = queueStore.getCurrentUserId();
    if (queueUser !== userId) {
      this.onUserChange(userId);
      return;
    }
    if (queueStore.revivePendingAuthErrors(userId) === 0) return;
    this.drainAfterPass();
  }

  /**
   * Drains writes added while a pass may be running, which took its list
   * before them: a write queued behind undelivered ones, or revived ones.
   */
  drainAfterPass(): void {
    if (this.isProcessing) this.rerunAfterPass = true;
    this.requestDrain();
  }

  onOnline(): void {
    logger.info('📡 Queue: Network online, starting queue processing');
    this.processQueue().catch(error => {
      logger.error('Failed to process queue on online:', error);
    });
  }

  /**
   * Debounced drain for positive evidence the API is reachable while `isOnline`
   * never flipped — the case the offline→online trigger misses. `processQueue`
   * no-ops when offline, empty or busy, so calling this liberally is safe. The
   * soonest request stands: a pass asks again for what it leaves held.
   */
  requestDrain(delayMs = 600): void {
    const dueAt = Date.now() + delayMs;
    if (this.drainTimer && this.drainDueAt <= dueAt) return;
    this.cancelPendingDrain();
    this.drainDueAt = dueAt;
    this.drainTimer = setTimeout(() => {
      this.drainTimer = null;
      this.processQueue().catch(error => {
        logger.error('Failed to drain queue:', error);
      });
    }, delayMs);
  }

  /** Drops an unfired drain so no timer wakes against dead credentials. Queue
   * entries themselves stay. */
  cancelPendingDrain(): void {
    if (!this.drainTimer) return;
    clearTimeout(this.drainTimer);
    this.drainTimer = null;
  }

  /**
   * Replays nothing for about `ms`, or only holds `operationName` back when the
   * API asked the wait of that operation alone.
   */
  holdDrain(ms: number, operationName?: string): void {
    // Each budget refuses on its own clock: a shorter wait never lifts a longer one.
    const until = Date.now() + withJitter(ms);
    if (operationName === undefined) {
      this.drainNotBefore = Math.max(this.drainNotBefore, until);
    } else {
      this.operationNotBefore.set(
        operationName,
        Math.max(this.operationNotBefore.get(operationName) ?? 0, until),
      );
    }
    this.requestDrain(this.drainHoldMs(operationName));
  }

  /**
   * How long the API would still refuse `operationName`, or any write when none
   * is named; 0 when it would not.
   */
  drainHoldMs(operationName?: string): number {
    const until = Math.max(
      this.drainNotBefore,
      operationName === undefined
        ? 0
        : this.operationNotBefore.get(operationName) ?? 0,
    );
    return Math.max(0, until - Date.now());
  }

  /** Lifts every hold; the budgets they tracked belonged to the old session. */
  releaseDrainHold(): void {
    this.drainNotBefore = 0;
    this.operationNotBefore.clear();
  }

  /** Wakes a drain when the first hold among `waiting` ends, if one is held. */
  private requestDrainWhenHoldsEnd(waiting: readonly QueuedMutation[]): void {
    const holds = waiting
      .map(({ operationName }) => this.drainHoldMs(operationName))
      .filter(holdMs => holdMs > 0);
    if (holds.length > 0) this.requestDrain(Math.min(...holds));
  }

  onOffline(): void {
    logger.info('📴 Queue: Network offline, queue processing paused');
  }

  /**
   * `userId` is signed in: what they left waiting shows and replays, and what
   * anyone else left goes.
   */
  onUserChange(userId: string): void {
    queueStore.keepOnlyUser(userId);
    queueStore.setCurrentUserId(userId);

    // A sign-in is what makes an auth-parked write replayable again, and both
    // a fresh login and a same-user re-login funnel through here.
    queueStore.revivePendingAuthErrors(userId);

    // A session end cleared the pending writes; a same-user sign-in keeps its queue.
    const client = getApolloClient();
    if (client) {
      pendingWritesOf(client.cache).restore(queueStore.getPendingWrites());
    }

    if (isDeviceOnline()) {
      this.processQueue().catch(error => {
        logger.error('Failed to process queue on user change:', error);
      });
    }
  }

  onLogout(userId: string): void {
    logger.info(`👋 Queue: User ${userId} logged out, clearing queue`);
    queueStore.clearQueueForUser(userId);
    queueStore.clearCurrentUserId();
    this.forgetSessionState();
  }

  /** Drops what a pass carried for the ended session; queue entries stay. */
  forgetSessionState(): void {
    this.rerunAfterPass = false;
  }
}

export const queueManager = new QueueManager();

// Cancel only: a rejected refresh token is not the user choosing to discard
// unsynced work, so entries wait for that user's next sign-in. Deleting them is
// `onLogout`'s job, on the deliberate sign-out path.
registerSessionTeardown('offline-queue', () => {
  queueManager.cancelPendingDrain();
  queueManager.releaseDrainHold();
  queueManager.forgetSessionState();
  // The store is write-through over an in-RAM mirror. Dropping the mirror keeps
  // it from outliving the blob and answering the next session from memory.
  queueStore.invalidateCache();
  // The entries wait under their user's id; no one else on this phone reads them.
  queueStore.clearCurrentUserId();
});
