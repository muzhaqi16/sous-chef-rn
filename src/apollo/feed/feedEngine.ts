import type { ApolloClient } from '@apollo/client';
import { requireApolloClient } from '#apollo/clientRegistry';
import { classifyError } from '#apollo/offlineQueue/queueErrorPolicy';
import { queueManager } from '#apollo/offlineQueue/queueManager';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import {
  SyncPageStatus,
  SyncPokeKind,
  type SyncScopeKind,
} from '#graphql/generated/schemaTypes';
import { getDeviceId } from '#services/auth/deviceId';
import { Telemetry } from '#services/telemetry';
import { registerSessionTeardown } from '#store/sessionTeardown';
import { backoffDelay } from '#utils/backoff';
import { scheduleIdle } from '#utils/scheduleIdle';
import { serverWaitMs, withJitter } from '#apollo/utils/rateLimit';
import { logger } from '#utils/environment';
import { markSinceStart } from '#utils/measureMarks';
import type { RefreshOutcome } from '#utils/refreshOutcome';
import { isApiUnavailable } from '#store/networkAccessors';
import type { FeedPokesSubscription } from './feed.generated';
import { FeedScopesDocument } from './feed.generated';
import {
  clearPositions,
  forgetPosition,
  heldScopes,
  holdPosition,
  positionOf,
} from '#replica/feedPositions';
import { heldReplica } from '#replica/heldReplica';
import {
  keptAcrossSessions,
  scopesWithoutPosition,
} from '#replica/localReplica';
import {
  adapterOfKind,
  FEED_ADAPTERS,
  FEED_KINDS,
  REPLICA_SCOPES,
} from './feedRegistry';
import { STOPPED_TO_WAIT } from './readWholeScopes';
import type { FeedAdapter, FeedPage, ReachChange, ReachedScope } from './types';

/** The API refuses a pull or a full read naming more. */
const MAX_SCOPES_PER_CALL = 25;
/**
 * Kinds read at once. Android's OkHttp runs at most 5 requests per host and the
 * start-up queries need one.
 */
const CONCURRENT_KINDS = 4;
const TRANSIENT_BACKOFF = { baseMs: 1000, maxMs: 60_000, jitter: 0.25 };
/** Failed passes in a row after which what the feed owes is failed, not loading. */
const STALL_AFTER_FAILURES = 3;

type Poke = FeedPokesSubscription['mySyncPokes'];

/** How a full read ended: `stopped` is a wait, not a failure. */
type ReadOutcome = 'read' | 'stopped' | 'failed';

const readScopesPage = (
  client: ApolloClient,
  after: string | null,
  kinds: SyncScopeKind[],
) =>
  client.query({
    query: FeedScopesDocument,
    // No `first`: the server's page holds a typical reach whole.
    variables: { after, kinds },
    fetchPolicy: 'no-cache',
  });

/**
 * Keeps held scopes current: reads what the person reaches, pulls what moved,
 * and reads in full what has no position. One pass at a time; what arrives
 * during one joins it, so a burst of signals costs one more pull. Within a pass
 * the kinds are read four at a time, in `FEED_ADAPTERS`' order.
 */
export class FeedEngine {
  private enabled = false;
  /** Asked of the server by name: one it is not asked for, it never lists. */
  private kinds: SyncScopeKind[] = [];
  private draining = false;
  private scopesOwed = false;
  /** The reach of the kinds a session's first read left for after the rest. */
  private laterReachOwed = false;
  /** The owed read of the reach answers a change made on another device. */
  private announceOwed = false;
  /** This session has read the reach once: what it held before is known. */
  private reachRead = false;
  private readonly reachListeners = new Set<(change: ReachChange) => void>();
  private readonly owed = new Map<string, string>();
  /** Owed scopes a poke named, until a pull answers them. */
  private readonly poked = new Set<string>();
  /** Full reads asked for what the feed omits, kept until one is answered. */
  private readonly fullReadsOwed = new Map<string, string>();
  /** Full reads of scopes no first screen waits on, made a batch at a time after the pass. */
  private readonly fillsOwed = new Map<string, string>();
  private filling = false;
  private cancelFill: (() => void) | undefined;
  /** Only ever moves later: a shorter wait never lifts a longer one. */
  private notBefore = 0;
  /** Passes in a row with a transient failure, for the backoff. */
  private failures = 0;
  /** This pass: a request failed transiently, and one was answered. */
  private passFailed = false;
  private passAnswered = false;
  /** This pass: a read was refused for a reason asking again will not change. */
  private passRefused = false;
  /** This pass: what first kept it from reading, a wait it was told included. */
  private passError: unknown;
  /** The refusal that named the wait `notBefore` holds. */
  private waitError: unknown;
  private stalled = false;
  private readonly stallWatchers = new Set<() => void>();
  private wakeTimer: ReturnType<typeof setTimeout> | undefined;
  private wakeAt = Number.POSITIVE_INFINITY;
  private pass: Promise<RefreshOutcome> = Promise.resolve({});
  /** Moves on at each stop, so a pass outlived by its session writes nothing. */
  private session = 0;

  start(kinds: readonly SyncScopeKind[] = FEED_KINDS): void {
    this.kinds = [...kinds];
    this.enabled = true;
    this.catchUp();
  }

  private adapterFor(kind: string): FeedAdapter | undefined {
    const adapter = adapterOfKind(kind);
    return adapter && this.kinds.includes(adapter.kind) ? adapter : undefined;
  }

  /** A kind with scopes no first screen waits on (`fillsLater`). */
  private readsLater(kind: SyncScopeKind): boolean {
    return this.adapterFor(kind)?.fillsLater !== undefined;
  }

  stop(): void {
    this.enabled = false;
    this.session += 1;
    this.scopesOwed = false;
    this.laterReachOwed = false;
    this.announceOwed = false;
    this.reachRead = false;
    this.owed.clear();
    this.poked.clear();
    this.fullReadsOwed.clear();
    this.fillsOwed.clear();
    this.cancelFill?.();
    this.cancelFill = undefined;
    this.notBefore = 0;
    this.failures = 0;
    this.passRefused = false;
    this.setStalled(false);
    clearTimeout(this.wakeTimer);
    this.wakeTimer = undefined;
    this.wakeAt = Number.POSITIVE_INFINITY;
  }

  /**
   * On a connection or a change of reach: re-reads what the person reaches.
   * With `announce`, the scopes it gains and drops are reported.
   */
  catchUp({ announce = false }: { announce?: boolean } = {}): void {
    if (!this.enabled) return;
    this.scopesOwed = true;
    if (announce) this.announceOwed = true;
    this.drain();
  }

  /**
   * Whether the feed cannot read what it owes: its last pass had a read
   * refused, or passes keep failing. A scope it has not read is then failed,
   * not loading. It still reads again at every signal.
   */
  readonly isStalled = (): boolean => this.stalled;

  readonly watchStalled = (watcher: () => void): (() => void) => {
    this.stallWatchers.add(watcher);
    return () => {
      this.stallWatchers.delete(watcher);
    };
  };

  /**
   * Asked for by the person: what failed is loading again while it is read.
   * Settles when the pass that reads it ends, with what kept it from reading.
   */
  retry(): Promise<RefreshOutcome> {
    this.setStalled(false);
    this.catchUp();
    return this.whenSettled();
  }

  private setStalled(next: boolean): void {
    if (next === this.stalled) return;
    this.stalled = next;
    for (const watcher of [...this.stallWatchers]) watcher();
  }

  /** Told the scopes each announced read gained and dropped. */
  onReachChanged(listener: (change: ReachChange) => void): () => void {
    this.reachListeners.add(listener);
    return () => {
      this.reachListeners.delete(listener);
    };
  }

  receivePoke({ kind, scope, originDeviceId }: Poke): void {
    if (!this.enabled) return;
    if (kind === SyncPokeKind.ReachChanged) {
      // The origin is null when someone else acted, and names the device
      // when the person did.
      const own = !!originDeviceId && originDeviceId === getDeviceId();
      this.catchUp({ announce: !own });
      return;
    }
    if (!scope || !this.adapterFor(scope.kind)) return;
    if (positionOf(scope.id)?.cursor === scope.cursor) return;
    // The origin is null unless one write of this person's made the whole range.
    if (originDeviceId && originDeviceId === getDeviceId()) return;
    this.owed.set(scope.id, scope.kind);
    this.poked.add(scope.id);
    this.drain();
  }

  /**
   * Reads a held scope in full, for what the feed does not report. It joins the
   * pass, so it waits as any read does: for the API, a refusal's wait and the
   * scope's own create. Asked before `start` (which runs with the session), it
   * waits for the start.
   */
  refresh(kind: string, scopeId: string): void {
    if (!adapterOfKind(kind)) return;
    this.fillsOwed.delete(scopeId);
    this.fullReadsOwed.set(scopeId, kind);
    this.drain();
  }

  /** Owed full reads not waiting on the scope's own create. */
  private fullReadsReady(adapter?: FeedAdapter): string[] {
    return [...this.fullReadsOwed].flatMap(([id, kind]) => {
      const owner = this.adapterFor(kind);
      return owner &&
        (!adapter || owner === adapter) &&
        !queueStore.holdsCreateFor(id)
        ? [id]
        : [];
    });
  }

  private drain(): void {
    if (!this.enabled || this.draining) return;
    this.draining = true;
    const { session } = this;
    this.passFailed = false;
    this.passAnswered = false;
    this.passRefused = false;
    this.passError = undefined;
    this.pass = this.runOwed(session)
      .catch((error: unknown) => {
        logger.warn('Feed: a pass stopped', error);
        this.passError ??= error;
      })
      .then(() => {
        const outcome = { error: this.passError };
        this.draining = false;
        this.countFailures(this.passFailed, this.passAnswered);
        if (session === this.session) {
          this.setStalled(
            this.passRefused || this.failures >= STALL_AFTER_FAILURES,
          );
        }
        if (
          !this.scopesOwed &&
          !this.laterReachOwed &&
          this.owed.size + this.fullReadsOwed.size === 0
        ) {
          markSinceStart('feed:caught_up');
        }
        // A stop and start while it ran left the new session's work waiting on it.
        if (session !== this.session) this.drain();
        this.scheduleFill();
        return outcome;
      });
  }

  /** The backoff grows with each failed pass, and resets once one succeeds. */
  private countFailures(failed: boolean, answered: boolean): void {
    if (failed) this.failures += 1;
    else if (answered) this.failures = 0;
  }

  /** Settles when the pass running now has ended, with what kept it from reading. */
  whenSettled(): Promise<RefreshOutcome> {
    return this.pass;
  }

  private isCurrent(session: number): boolean {
    return this.enabled && session === this.session;
  }

  private async runOwed(session: number): Promise<void> {
    // A scope answering `RESYNC_REQUIRED` from a position it just gave would
    // otherwise be read in full for as long as the pass runs.
    const readInFull = new Set<string>();
    while (
      this.isCurrent(session) &&
      (this.scopesOwed ||
        this.laterReachOwed ||
        this.owed.size > 0 ||
        this.fullReadsReady().length > 0) &&
      this.mayAsk()
    ) {
      const reach = this.reachToRead();
      if (reach && !this.reachRead) this.readFirst(session);
      if (reach && !(await this.readReachable(session, reach))) return;
      if (!(await this.pullOwed(session, readInFull))) return;
    }
  }

  /**
   * Asks for what the first screen shows, beside the session's first read of
   * the reach. The pass neither waits for it nor fails with it: it reads the
   * same scopes in its turn, after any wait the server named to this one.
   */
  private readFirst(session: number): void {
    const client = requireApolloClient();
    const mayAsk = () => this.isCurrent(session) && this.mayAsk();
    for (const kind of this.kinds) {
      this.adapterFor(kind)
        ?.readFirst?.(client, mayAsk)
        .then(land => {
          if (this.isCurrent(session)) land?.();
        })
        .catch((error: unknown) => {
          logger.warn('Feed: a first read stopped', error);
          if (this.isCurrent(session)) this.holdAsTold(error);
        });
    }
  }

  /**
   * The kinds the next read of the reach names, if one is owed. A session's
   * first leaves the kinds no first screen waits on until the rest are read.
   */
  private reachToRead(): SyncScopeKind[] | null {
    if (this.scopesOwed) {
      const eager = this.kinds.filter(kind => !this.readsLater(kind));
      const split =
        !this.reachRead && eager.length > 0 && eager.length < this.kinds.length;
      return split ? eager : this.kinds;
    }
    const otherWorkOwed =
      this.owed.size > 0 || this.fullReadsReady().length > 0;
    return this.laterReachOwed && !otherWorkOwed
      ? this.kinds.filter(kind => this.readsLater(kind))
      : null;
  }

  /** Every request asks first: a wait one was told holds them all. */
  private mayAsk(): boolean {
    if (isApiUnavailable()) return false;
    const wait = this.notBefore - Date.now();
    if (wait <= 0) return true;
    this.passError ??= this.waitError;
    this.wakeIn(wait);
    return false;
  }

  /** The earliest wake owed stands: a later one never puts it off. */
  private wakeIn(ms: number): void {
    const at = Date.now() + ms;
    if (this.wakeTimer !== undefined && this.wakeAt <= at) return;
    clearTimeout(this.wakeTimer);
    this.wakeAt = at;
    this.wakeTimer = setTimeout(() => {
      this.wakeTimer = undefined;
      this.wakeAt = Number.POSITIVE_INFINITY;
      this.drain();
    }, ms);
  }

  /**
   * A wait the server names (a rate limit, a shed) holds every request until
   * it ends; a later, shorter one never lifts it. Another transient refusal
   * (`RETRY`, a lost connection, a 5xx) is asked again after a backoff, or
   * sooner if something else asks: nothing else wakes a pass the socket did
   * not see fail. Any other refusal is asked again only at the next signal,
   * and stalls the feed meanwhile.
   */
  private paceAfter(error: unknown): void {
    this.passError ??= error ?? new Error('Feed: an answer held no data');
    if (this.holdAsTold(error)) return;
    const { type, retryable } = classifyError(error);
    if (retryable && (type === 'network' || type === 'server')) {
      this.passFailed = true;
      this.wakeIn(backoffDelay(this.failures, TRANSIENT_BACKOFF));
      return;
    }
    this.passRefused = true;
  }

  /** Holds every request for the wait a refusal names; false where it names none. */
  private holdAsTold(error: unknown): boolean {
    const wait = serverWaitMs(error);
    if (wait === null) return false;
    this.waitError = error;
    this.notBefore = Math.max(this.notBefore, Date.now() + withJitter(wait));
    this.wakeIn(this.notBefore - Date.now());
    return true;
  }

  /** False leaves the read owed, and removes nothing. */
  private async readReachable(
    session: number,
    kinds: SyncScopeKind[],
  ): Promise<boolean> {
    const client = requireApolloClient();
    const reached = new Map<string, { kind: string; cursor: string }>();
    let after: string | null = null;
    let hasNextPage = true;
    // Taken up before asking: a change of reach during the read asks again.
    const restOfReach = !this.scopesOwed;
    const announces = !restOfReach && this.announceOwed;
    if (restOfReach) {
      this.laterReachOwed = false;
    } else {
      this.scopesOwed = false;
      this.announceOwed = false;
      this.laterReachOwed = kinds.length < this.kinds.length;
    }
    const owedAgain = () => {
      if (restOfReach) {
        this.laterReachOwed = true;
        return;
      }
      this.scopesOwed = true;
      if (announces) this.announceOwed = true;
    };
    while (hasNextPage) {
      if (!this.mayAsk()) {
        owedAgain();
        return false;
      }
      const { data, error }: Awaited<ReturnType<typeof readScopesPage>> =
        await readScopesPage(client, after, kinds);
      if (!this.isCurrent(session)) return false;
      if (error || !data) {
        owedAgain();
        this.paceAfter(error);
        return false;
      }
      this.passAnswered = true;
      for (const { node } of data.syncScopesConnection.edges) {
        // A read of part of the reach speaks for the kinds it named only.
        if (!kinds.includes(node.kind)) continue;
        reached.set(node.id, { kind: node.kind, cursor: node.cursor });
      }
      ({ hasNextPage } = data.syncScopesConnection.pageInfo);
      after = data.syncScopesConnection.pageInfo.endCursor ?? null;
      if (hasNextPage && !after) {
        owedAgain();
        return false;
      }
    }

    // A launch, a sign-in or a reconnect catches up silently.
    const reports = announces && this.reachRead;
    this.reachRead = true;
    const gained = reports ? this.unheld(reached) : [];
    const dropped = this.evictMissing(reached, kinds);
    if (reports && (gained.length > 0 || dropped.length > 0)) {
      for (const listener of this.reachListeners) listener({ gained, dropped });
    }
    for (const kind of kinds) {
      // A reached scope's kind is the feed's string.
      const named: string = kind;
      this.adapterFor(kind)?.reached?.(
        [...reached].flatMap(([id, scope]) =>
          scope.kind === named ? [id] : [],
        ),
      );
    }
    for (const [id, { kind, cursor }] of reached) {
      if (this.adapterFor(kind) && positionOf(id)?.cursor !== cursor) {
        this.owed.set(id, kind);
      }
    }
    return true;
  }

  /** Reached scopes the device holds nothing of. */
  private unheld(
    reached: ReadonlyMap<string, { kind: string }>,
  ): ReachedScope[] {
    return [...reached].flatMap(([id, { kind }]) => {
      const adapter = this.adapterFor(kind);
      return adapter && positionOf(id) === undefined && !adapter.holds(id)
        ? [{ id, kind }]
        : [];
    });
  }

  /**
   * Removes the held scopes of `kinds` the read did not reach, those held with
   * no position included, and names them.
   */
  private evictMissing(
    reached: ReadonlyMap<string, unknown>,
    kinds: readonly SyncScopeKind[],
  ): ReachedScope[] {
    const store = heldReplica();
    const held = new Map<string, { readonly kind: string }>([
      ...(store ? scopesWithoutPosition(store) : []),
      ...heldScopes(),
    ]);
    const gone = [...held].flatMap(([id, { kind }]) => {
      const adapter = this.adapterFor(kind);
      return !reached.has(id) &&
        adapter &&
        kinds.includes(adapter.kind) &&
        !queueStore.holdsCreateFor(id)
        ? [{ id, kind, adapter }]
        : [];
    });
    for (const { id, adapter } of gone) this.evict(adapter, id);
    return gone.map(({ id, kind }) => ({ id, kind }));
  }

  private evict(adapter: FeedAdapter, id: string): void {
    this.owed.delete(id);
    this.poked.delete(id);
    this.fullReadsOwed.delete(id);
    adapter.evict(id);
    forgetPosition(id);
    Telemetry.increment('feed_evicted_total', 1, { kind: adapter.kind });
  }

  /**
   * Runs each kind's pulls and full reads, `CONCURRENT_KINDS` kinds at a time
   * in `FEED_ADAPTERS`' order. A kind that fails leaves its scopes owed and the
   * others go on; false once any did, or a wait stopped them.
   */
  private async pullOwed(
    session: number,
    readInFull: Set<string>,
  ): Promise<boolean> {
    const kinds = FEED_ADAPTERS.filter(({ kind }) => this.kinds.includes(kind));
    let next = 0;
    const takeKinds = async (): Promise<boolean> => {
      let complete = true;
      for (let adapter = kinds[next++]; adapter; adapter = kinds[next++]) {
        if (!this.isCurrent(session)) return false;
        if (!(await this.readKind(adapter, session, readInFull))) {
          complete = false;
        }
      }
      return complete;
    };
    const workers = await Promise.all(
      Array.from({ length: CONCURRENT_KINDS }, () => takeKinds()),
    );
    return workers.every(Boolean) && this.isCurrent(session);
  }

  /** One kind's owed pulls, then its full reads. False leaves the rest owed. */
  private async readKind(
    adapter: FeedAdapter,
    session: number,
    readInFull: Set<string>,
  ): Promise<boolean> {
    const unread: string[] = [];
    const ready = [...this.owed]
      .filter(([, kind]) => this.adapterFor(kind) === adapter)
      .map(([id]) => id)
      .filter(id => {
        const waits = queueStore.holdsCreateFor(id);
        // Queue-drained catches it up once the create is answered.
        if (waits) this.owed.delete(id);
        return !waits;
      })
      .filter(id => {
        if (positionOf(id) !== undefined) return true;
        // From no position a pull answers no `applied` and can only ask for
        // the full read, so the scope is read in full, or filled later.
        this.owed.delete(id);
        if (!adapter.holds(id) && adapter.fillsLater?.(id)) {
          this.fillsOwed.set(id, adapter.kind);
        } else {
          this.fullReadsOwed.set(id, adapter.kind);
        }
        return false;
      });
    for (let at = 0; at < ready.length; at += MAX_SCOPES_PER_CALL) {
      if (!this.mayAsk()) return false;
      const batch = ready.slice(at, at + MAX_SCOPES_PER_CALL);
      const pulled = await this.pullBatch(adapter, batch, unread, session);
      if (!pulled) return false;
    }
    for (const id of this.fullReadsReady(adapter)) {
      if (!unread.includes(id)) unread.push(id);
    }
    const toRead = unread
      .filter(id => {
        if (!readInFull.has(id)) return true;
        this.fullReadsOwed.delete(id);
        return false;
      })
      .sort(
        (a, b) => Number(adapter.isOnScreen(b)) - Number(adapter.isOnScreen(a)),
      );
    for (let at = 0; at < toRead.length; at += MAX_SCOPES_PER_CALL) {
      const batch = toRead.slice(at, at + MAX_SCOPES_PER_CALL);
      for (const id of batch) readInFull.add(id);
      if ((await this.readWhole(adapter, batch, session)) !== 'read') {
        return false;
      }
    }
    return true;
  }

  private async pullBatch(
    adapter: FeedAdapter,
    batch: readonly string[],
    unread: string[],
    session: number,
  ): Promise<boolean> {
    const client = requireApolloClient();
    const startedAt = performance.now();
    // Taken up before asking: a poke during the pull can name a change its
    // answer cannot hold, so it has to owe another.
    for (const id of batch) this.owed.delete(id);
    const poked = new Set(batch.filter(id => this.poked.delete(id)));
    const answer = await adapter.pull(
      client,
      batch.map(id => ({
        id,
        cursor: positionOf(id)?.cursor ?? null,
        poked: poked.has(id),
      })),
    );
    if (!this.isCurrent(session)) return false;
    if (answer.data === undefined) {
      for (const id of batch) this.owed.set(id, adapter.kind);
      for (const id of poked) this.poked.add(id);
      this.paceAfter(answer.error);
      return false;
    }
    this.passAnswered = true;
    const { data: pages } = answer;
    for (const page of pages) {
      this.settle(adapter, page, unread);
      if (page.hasMore && poked.has(page.scopeId)) this.poked.add(page.scopeId);
    }
    Telemetry.histogram('feed_pull_ms', performance.now() - startedAt);
    const applied = pages.flatMap(page => page.applied);
    if (applied.length > 0) queueManager.settleFromFeed(applied);
    return true;
  }

  private settle(adapter: FeedAdapter, page: FeedPage, unread: string[]): void {
    const { scopeId, status, cursor, hasMore } = page;
    if (status === SyncPageStatus.Unavailable) {
      this.evict(adapter, scopeId);
      return;
    }
    if (status === SyncPageStatus.ResyncRequired || !cursor) {
      if (status === SyncPageStatus.ResyncRequired && positionOf(scopeId)) {
        Telemetry.increment('feed_resync_total', 1, { kind: adapter.kind });
      }
      if (adapter.fillsLater?.(scopeId)) {
        this.fillsOwed.set(scopeId, adapter.kind);
        return;
      }
      // Owed as well, so a pass that stops before reading it leaves it to the next.
      this.fullReadsOwed.set(scopeId, adapter.kind);
      unread.push(scopeId);
      return;
    }
    page.apply();
    // Last, so a position never claims rows the device does not have.
    const held = positionOf(scopeId);
    holdPosition(scopeId, {
      kind: adapter.kind,
      cursor,
      snapshotAt: held?.snapshotAt ?? 0,
    });
    if (hasMore) this.owed.set(scopeId, adapter.kind);
  }

  /** Owes the next fill `delayMs` from now, once the host is idle. */
  private scheduleFill(delayMs = 0): void {
    if (
      !this.enabled ||
      this.filling ||
      this.cancelFill ||
      this.fillsOwed.size === 0
    ) {
      return;
    }
    const { session } = this;
    const timer = setTimeout(() => {
      this.cancelFill = scheduleIdle(() => {
        this.cancelFill = undefined;
        void this.fillNext(session);
      });
    }, delayMs);
    this.cancelFill = () => clearTimeout(timer);
  }

  /**
   * Reads the next owed fills of one kind in full, as many as a call names. A
   * pass running, or a refusal's wait, leaves them to the pass's end, which
   * owes them again.
   */
  private async fillNext(session: number): Promise<void> {
    if (!this.isCurrent(session) || this.draining || !this.mayAsk()) return;
    const [next] = this.fillsOwed;
    if (!next) return;
    const [, kind] = next;
    const batch = [...this.fillsOwed]
      .filter(([, owedKind]) => owedKind === kind)
      .slice(0, MAX_SCOPES_PER_CALL)
      .map(([id]) => id);
    // To the back until they are read, so a batch that keeps failing holds up none.
    for (const id of batch) {
      this.fillsOwed.delete(id);
      this.fillsOwed.set(id, kind);
    }
    const adapter = this.adapterFor(kind);
    this.filling = true;
    const outcome: ReadOutcome = adapter
      ? await this.readWhole(adapter, batch, session).catch(
          (error: unknown): ReadOutcome => {
            logger.warn('Feed: a fill stopped', error);
            return 'failed';
          },
        )
      : 'read';
    this.filling = false;
    if (outcome === 'read' && this.isCurrent(session)) {
      for (const id of batch) this.fillsOwed.delete(id);
    }
    // A fill is a pass of its own for the backoff.
    this.countFailures(outcome === 'failed', outcome === 'read');
    // Their positions are pulled by the next pass a signal starts, never by a
    // fill: a server answering `RESYNC_REQUIRED` to one must not become a loop.
    this.scheduleFill(
      outcome === 'read' ? 0 : backoffDelay(this.failures, TRANSIENT_BACKOFF),
    );
  }

  /**
   * Lands what the read finished. A scope the answer leaves out, or a read
   * stopped short, leaves the rest owed.
   */
  private async readWhole(
    adapter: FeedAdapter,
    ids: readonly string[],
    session: number,
  ): Promise<ReadOutcome> {
    const client = requireApolloClient();
    const answer = await adapter.snapshots(client, ids, () => this.mayAsk());
    if (!this.isCurrent(session)) return 'stopped';
    const { kind } = adapter;
    for (const { scopeId, status, cursor, replace } of answer.data) {
      this.fullReadsOwed.delete(scopeId);
      if (status === SyncPageStatus.Unavailable) {
        this.evict(adapter, scopeId);
      } else if (status === SyncPageStatus.Current && cursor) {
        replace();
        holdPosition(scopeId, {
          kind,
          cursor,
          snapshotAt: Date.now(),
        });
        // What landed during the read comes from its position.
        this.owed.set(scopeId, kind);
      }
    }
    if (answer.error === undefined || answer.data.length > 0) {
      Telemetry.increment('feed_snapshot_total', answer.data.length, { kind });
    }
    if (answer.error === undefined) {
      this.passAnswered = true;
      return 'read';
    }
    if (answer.error === STOPPED_TO_WAIT) return 'stopped';
    this.paceAfter(answer.error);
    return 'failed';
  }
}

export const feedEngine = new FeedEngine();

registerSessionTeardown('change-feed', () => {
  feedEngine.stop();
  // What no account owns stays, with its rows (`localReplica`).
  clearPositions(keptAcrossSessions(REPLICA_SCOPES).kinds);
});
