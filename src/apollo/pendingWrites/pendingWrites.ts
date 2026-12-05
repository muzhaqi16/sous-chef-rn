import type { ApolloCache, OperationVariables } from '@apollo/client';
import type { DocumentNode } from 'graphql';
import {
  dependencyIdsOf,
  inputOnSurvivingRow,
  queuedSubject,
  withoutSubjects,
} from '#apollo/offlineQueue/queuedSubject';
import { unconfirmedCreates } from '#apollo/offline/unconfirmedCreates';
import type { RowAdoption } from '#apollo/offlineQueue/types';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { returnedVersionOf, versionOf } from '#apollo/utils/returnedVersion';
import { completeLocalEntity } from '#apollo/utils/writeLocalEntity';
import type { Settled } from '#apollo/utils/settleMutation';
import { generateEntityId } from '#utils/generateEntityId';
import { generateId } from '#utils/generateId';
import { isRecord } from '#utils/isRecord';
import { errorService } from '#services/errorService';
import { LOCAL_WRITES } from './localWriteRegistry';
import { ApolloLayers } from './apolloLayers';
import type { LocalEffects, ReferenceReader } from '#replica/pendingWrite';
import { replicaNow } from '#replica/replicaClock';
import type {
  RegisteredConflict,
  RegisteredWrite,
  LocalWriteTable,
} from './types';
import type { LocalInputs, PendingWrite } from '#replica/pendingWrite';

/** What `send` hands the mutation: a replay reads the same context off its entry. */
export interface LocalWriteSend<
  TVariables extends OperationVariables = OperationVariables,
> {
  variables: TVariables;
  context: { localFirst: true; pendingWriteId: string };
  /** Masking applies only to what `mutate` returns; a commit reads the whole answer. */
  update: (cache: ApolloCache, result: { data?: unknown }) => void;
  /** Set for a write the replica holds, whose answer settles in its rows only. */
  fetchPolicy?: 'no-cache';
}

const REPLICA_SEND: { fetchPolicy: 'no-cache' } = { fetchPolicy: 'no-cache' };

/** A write on its way, which a later write to its row or a child of it waits for. */
interface Sending {
  subjectIds: readonly string[];
  mintedIds: readonly string[];
  answered: Promise<Answered>;
}

interface Answered {
  settled: Settled<unknown>;
  data: unknown;
}

/** The replica, while it shows some operations' writes. */
type Replica = LocalEffects & {
  uncaptured(write: PendingWrite): boolean;
  landRead(data: unknown): void;
};

/**
 * The changes the server has not taken, from the queue's side: every write
 * reaches its local effects through here, shown by the replica when it binds
 * the operation and by Apollo's optimistic layers otherwise. The order of
 * sends, the queue's hold on each write and the versions answers returned are
 * kept here, whichever store shows the write.
 */
export class PendingWrites {
  private readonly layers: ApolloLayers;
  private replica: Replica | null = null;
  private queued = new Set<string>();
  private sending = new Map<string, Sending>();
  /** The newest version answers returned: a layer's copy of a row can lag it. */
  private answeredVersions = new Map<string, number>();

  /** The online tier's entities, read from this cache with its pending layers. */
  private readonly reference: ReferenceReader;

  constructor(
    private readonly cache: ApolloCache,
    private readonly table: LocalWriteTable,
  ) {
    this.layers = new ApolloLayers(cache, table);
    this.reference = referenceReaderOf(cache);
  }

  /** A layer's own write is running, not a write to the server's data. */
  get isApplying(): boolean {
    return this.layers.isApplying;
  }

  get(id: string): PendingWrite | undefined {
    return this.holderOf(id)?.get(id);
  }

  /**
   * The replica takes the writes of the operations it binds, and shows them in
   * its rows instead of a layer. Null hands them back to the layers. At launch
   * the layers hold nothing yet, so the replica is left for the queue's own
   * restore: reconciling it with no writes would undo its held rows' changes
   * only for that restore to make them again.
   */
  setReplica(replica: Replica | null): void {
    if (replica === this.replica) return;
    const handedBack = this.replica?.pending() ?? [];
    this.replica?.clear();
    this.replica = replica;
    const all = [...this.layers.pending(), ...handedBack];
    const bound = replica
      ? all.filter(write => replica.binds(write.operationName))
      : [];
    this.layers.restore(all.filter(write => !bound.includes(write)));
    if (replica && bound.length > 0) {
      replica.restore(this.captured(replica, bound));
    }
  }

  /**
   * A write made before the replica bound its operation lacks what the
   * replica's capture reads, so it is read now; what the write holds stays.
   */
  private captured(
    replica: Replica,
    writes: readonly PendingWrite[],
  ): PendingWrite[] {
    return writes.map(write =>
      replica.uncaptured(write)
        ? {
            ...write,
            inputs: {
              ...replica.capture(write.operationName, write.variables, {
                given: write.inputs,
                reference: this.reference,
              }),
              ...write.inputs,
            },
          }
        : write,
    );
  }

  /** The newest version of a row this device's own answers returned. */
  answeredVersionOf(rowId: string): number | undefined {
    return this.answeredVersions.get(rowId);
  }

  /** Never inside `cache.batch`, which undoes a layer added in its `update`. */
  begin(
    document: DocumentNode,
    variables: OperationVariables,
    given: LocalInputs = {},
  ): PendingWrite {
    const operationName = operationNameOf(document);
    const local = this.table[operationName];
    if (!local) {
      throw new Error(`No local write is registered for ${operationName}`);
    }
    const effects = this.effectsFor(operationName);
    const write: PendingWrite = {
      id: generateId(),
      operationName,
      document,
      variables: local.keyed ? withIdempotencyKey(variables) : variables,
      inputs: {
        ...given,
        ...effects.capture(operationName, variables, {
          given,
          reference: this.reference,
        }),
      },
    };
    effects.begin(write);
    return write;
  }

  /**
   * Shows the write at once and sends it once the earlier writes it builds on
   * have answered: sent at once it would reach the server first, as an edit
   * before its row's create, or at a version the earlier write moved. A write
   * on a row whose create was refused is refused with it, and only that
   * create's failure is reported; one naming other rows too goes without it.
   * `settle` runs the mutation and reads its outcome. Queued, the write stays
   * pending and the queue carries it. `given` is what only the caller knows,
   * such as a new row's display. The rows it mints read as unconfirmed until it
   * answers, so nothing asks the server for them first.
   */
  async send<TData, TVariables extends OperationVariables>(
    document: DocumentNode,
    variables: TVariables,
    settle: (send: LocalWriteSend<TVariables>) => Promise<Settled<TData>>,
    given?: LocalInputs,
  ): Promise<Settled<TData>> {
    const { subjectIds, mintedIds } = queuedSubject({
      mutation: document,
      variables,
    });
    mintedIds.forEach(id => unconfirmedCreates.mark(id));
    try {
      return await this.sendMarked(
        document,
        variables,
        settle,
        given,
        subjectIds,
        mintedIds,
      );
    } finally {
      mintedIds.forEach(id => unconfirmedCreates.confirm(id));
    }
  }

  private async sendMarked<TData, TVariables extends OperationVariables>(
    document: DocumentNode,
    variables: TVariables,
    settle: (send: LocalWriteSend<TVariables>) => Promise<Settled<TData>>,
    given: LocalInputs | undefined,
    subjectIds: string[],
    mintedIds: string[],
  ): Promise<Settled<TData>> {
    const write = this.begin(document, variables, given);
    const orderedBy = this.orderOf(write);
    const sentAs = orderedBy ? [...subjectIds, orderedBy] : subjectIds;
    const named = new Set([
      ...sentAs,
      ...dependencyIdsOf({ mutation: document, variables }),
    ]);
    const earlier = [...this.sending.values()].filter(({ subjectIds: ids }) =>
      ids.some(id => named.has(id)),
    );

    let answer: (answered: Answered) => void = () => undefined;
    const answered = new Promise<Answered>(resolve => {
      answer = resolve;
    });
    this.sending.set(write.id, { subjectIds: sentAs, mintedIds, answered });

    // What waits on this write hears of it on every way out, or it waits forever.
    let outcome: Answered = {
      settled: { status: 'failed', data: undefined },
      data: undefined,
    };
    try {
      const landed = await Promise.all(
        earlier.map(async entry => ({ ...entry, ...(await entry.answered) })),
      );
      const refusedRows = new Set(
        landed
          .filter(({ settled }) => settled.status === 'failed')
          .flatMap(({ mintedIds: minted }) => minted)
          .filter(id => named.has(id)),
      );
      const refused = landed.find(
        ({ settled, mintedIds: minted }) =>
          settled.status === 'failed' && minted.some(id => named.has(id)),
      );
      const current = this.get(write.id)?.variables ?? variables;
      // A write naming other rows too goes without a row whose create failed.
      const remaining = refused
        ? withoutSubjects(
            { mutation: document, variables: current },
            refusedRows,
          )
        : current;
      const onlyRefusedRows =
        !!refused &&
        (remaining === current ||
          remaining === undefined ||
          dependencyIdsOf({ mutation: document, variables }).some(id =>
            refusedRows.has(id),
          ));
      if (refused && onlyRefusedRows) {
        this.drop(write.id);
        outcome = { settled: refused.settled, data: undefined };
        return { ...refused.settled, data: undefined };
      }

      let data: unknown;
      const { input } = remaining ?? current;
      const sentAt = replicaNow();
      const settled = await settle({
        variables: this.onAnsweredVersion({ ...variables, input }, subjectIds),
        context: { localFirst: true, pendingWriteId: write.id },
        update: (_cache, result) => {
          data = result.data;
        },
        ...this.sendPolicyOf(write.id),
      });
      if (settled.status === 'applied') {
        this.noteAnsweredVersion(subjectIds, data ?? settled.data);
        this.confirm(write.id, data ?? settled.data, sentAt);
      } else if (settled.status === 'failed') {
        this.drop(write.id);
      }
      outcome = { settled, data };
      return settled;
    } catch (error) {
      // Only reporting a failure can throw.
      this.drop(write.id);
      throw error;
    } finally {
      this.sending.delete(write.id);
      answer(outcome);
    }
  }

  /**
   * Adds to a write's inputs what was known only after it was made, such as
   * the store a check-in waited for. Queued with it from then on, so it comes
   * before the send.
   */
  amend(id: string, inputs: LocalInputs): void {
    this.holderOf(id)?.amend(id, inputs);
  }

  /** What `write` stays in order behind, beyond the rows it names. */
  orderOf(write: PendingWrite): string | undefined {
    return this.table[write.operationName]?.orderedBy?.(write);
  }

  /** The queue holds the write now: a later enqueue may supersede it. */
  markQueued(id: string): void {
    this.queued.add(id);
  }

  /** Refused, or superseded: the screen ends on what is under it. */
  drop(id: string): void {
    const holder = this.holderOf(id);
    this.queued.delete(id);
    holder?.drop(id);
  }

  /** A pull confirming its row settles the write (`LocalWrite.settlesFromFeed`). */
  settlesFromFeed(operationName: string): boolean {
    return this.table[operationName]?.settlesFromFeed === true;
  }

  /** A refusal keeps the write for the person, unless it has a retry of its own. */
  keepsRefusal(operationName: string): boolean {
    return this.table[operationName]?.recoverable !== false;
  }

  conflictOf(operationName: string): RegisteredConflict | undefined {
    return this.table[operationName]?.conflict;
  }

  /** A row read from the server, as the replica holds it where it holds the row. */
  landRead(data: unknown): void {
    this.replica?.landRead(data);
  }

  /** Writes the person sent back: they show again, and the queue carries them. */
  reopen(writes: readonly PendingWrite[]): void {
    writes.forEach(write => this.queued.add(write.id));
    const replica = this.replica;
    const bound = replica
      ? writes.filter(write => replica.binds(write.operationName))
      : [];
    if (replica && bound.length > 0) replica.reopen(bound);
    this.layers.reopen(writes.filter(write => !bound.includes(write)));
  }

  /** The server refused a queued write for good. */
  refuse(id: string): void {
    const holder = this.holderOf(id);
    this.queued.delete(id);
    const write = holder === this.replica ? holder.get(id) : undefined;
    holder?.refuse(id);
    if (write) {
      this.onOnline(write, online => online.refused?.(this.cache, write));
    }
  }

  /**
   * The server has it. `data` is its answer, or undefined for a removal it
   * answered gone; `sentAt` is when the request carrying it was sent.
   */
  confirm(id: string, data?: unknown, sentAt?: number): void {
    const holder = this.holderOf(id);
    this.queued.delete(id);
    const write = holder === this.replica ? holder.get(id) : undefined;
    holder?.confirm(id, data, sentAt);
    if (write) {
      this.onOnline(write, online => online.commit?.(this.cache, write, data));
    }
  }

  /** A replica-held write's change to what stays online, reported if it throws. */
  private onOnline(
    write: PendingWrite,
    run: (online: NonNullable<RegisteredWrite['online']>) => void,
  ): void {
    const online = this.table[write.operationName]?.online;
    if (!online) return;
    try {
      run(online);
    } catch (error) {
      errorService.reportError(error, {
        operation: `Settle ${write.operationName} online`,
      });
    }
  }

  /** A create the server merged: the writes held behind it go to the surviving row. */
  followMerge(
    adoption: RowAdoption,
    moves: (write: PendingWrite) => boolean,
  ): void {
    const { mintedId } = adoption;
    const moved = (write: PendingWrite): OperationVariables => {
      const sending = this.sending.get(write.id);
      const { input } = write.variables;
      return sending &&
        !sending.mintedIds.includes(mintedId) &&
        isRecord(input) &&
        moves(write)
        ? {
            ...write.variables,
            input: inputOnSurvivingRow(input, adoption),
          }
        : write.variables;
    };
    this.replica?.mapVariables(moved);
    this.layers.mapVariables(moved);
  }

  /** Drops the queued writes a later write superseded, which the queue has let go. */
  keepQueued(held: () => ReadonlySet<string>): void {
    if (this.queued.size === 0) return;
    const holding = held();
    const gone = [...this.queued].filter(id => !holding.has(id));
    if (gone.length === 0) return;
    this.followGone(new Map(), gone);
  }

  /**
   * The queue moved its writes onto a merged row, or let some go: the stores
   * show what it will send, and a queued write it dropped goes with it.
   */
  followQueue(stored: readonly PendingWrite[]): void {
    const carried = new Map(stored.map(({ id, variables }) => [id, variables]));
    this.followGone(
      carried,
      [...this.queued].filter(id => !carried.has(id)),
    );
  }

  /** The writes a stored queue carries, over a cache that holds none. */
  restore(writes: readonly PendingWrite[]): void {
    this.queued = new Set(writes.map(write => write.id));
    const replica = this.replica;
    const bound = replica
      ? writes.filter(write => replica.binds(write.operationName))
      : [];
    if (replica) replica.restore(this.captured(replica, bound));
    this.layers.restore(writes.filter(write => !bound.includes(write)));
  }

  clear(): void {
    this.replica?.clear();
    this.layers.clear();
    this.queued.clear();
    this.answeredVersions.clear();
  }

  /** After the batch an answer is written in: see `ApolloLayers.scheduleRebuild`. */
  scheduleRebuild(): void {
    this.layers.scheduleRebuild();
  }

  rebuild(): void {
    this.layers.rebuild();
  }

  /** The store that shows `operationName`'s writes. */
  private effectsFor(operationName: string): LocalEffects {
    return this.replica?.binds(operationName) ? this.replica : this.layers;
  }

  /** A write the replica holds settles its answer in the rows, never in Apollo's cache. */
  sendPolicyOf(id: string): { fetchPolicy?: 'no-cache' } {
    return this.replica?.holds(id) ? REPLICA_SEND : {};
  }

  /** The store that holds the write `id`, if any does. */
  private holderOf(id: string): LocalEffects | undefined {
    if (this.replica?.holds(id)) return this.replica;
    return this.layers.holds(id) ? this.layers : undefined;
  }

  private followGone(
    carried: ReadonlyMap<string, OperationVariables>,
    gone: readonly string[],
  ): void {
    gone.forEach(id => this.queued.delete(id));
    for (const effects of [this.replica, this.layers]) {
      effects?.follow(
        carried,
        gone.filter(id => effects.holds(id)),
      );
    }
  }

  /** Each row the answer returned, so a later write on any of them sends it. */
  private noteAnsweredVersion(
    subjectIds: readonly string[],
    data: unknown,
  ): void {
    for (const subject of subjectIds) {
      const returned = returnedVersionOf(data, subject);
      if (returned !== undefined) this.answeredVersions.set(subject, returned);
    }
  }

  /** Versions only rise, so what an answer returned is never older than the lock. */
  private onAnsweredVersion<TVariables extends OperationVariables>(
    variables: TVariables,
    subjectIds: readonly string[],
  ): TVariables {
    const { input } = variables;
    const [subject] = subjectIds;
    if (!isRecord(input) || !subject) return variables;
    const lock = versionOf(input);
    const answered = this.answeredVersions.get(subject);
    return lock === undefined || answered === undefined || answered <= lock
      ? variables
      : { ...variables, input: { ...input, version: answered } };
  }
}

/** The online tier's entities as `cache` holds them, its pending layers included. */
export function referenceReaderOf(cache: ApolloCache): ReferenceReader {
  return { complete: entity => completeLocalEntity(cache, entity) };
}

function withIdempotencyKey(variables: OperationVariables): OperationVariables {
  const { input } = variables;
  return isRecord(input)
    ? { ...variables, input: { ...input, idempotencyKey: generateEntityId() } }
    : variables;
}

const instances = new WeakMap<ApolloCache, PendingWrites>();

/** The cache's pending writes; a new client starts with none. */
export function pendingWritesOf(cache: ApolloCache): PendingWrites {
  const known = instances.get(cache);
  if (known) return known;
  const created = new PendingWrites(cache, LOCAL_WRITES);
  instances.set(cache, created);
  return created;
}

/** Shows the open replica's writes through `cache`'s pending writes (`restoreReplica`). */
export const showReplicaIn =
  (cache: ApolloCache) =>
  (replica: Replica | null): void => {
    pendingWritesOf(cache).setReplica(replica);
  };
