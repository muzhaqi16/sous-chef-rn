import type { ApolloCache, OperationVariables } from '@apollo/client';
import type { DocumentNode } from 'graphql';
import {
  deletesItsSubject,
  dependencyIdsOf,
  holdsBack,
  inputOnSurvivingRow,
  queuedSubject,
  restatedVersions,
  rowsDropped,
  withoutSubjects,
} from '#apollo/offlineQueue/queuedSubject';
import { unconfirmedCreates } from '#apollo/offline/unconfirmedCreates';
import type { RowAdoption } from '#apollo/offlineQueue/types';
import { operationNameOf } from '#apollo/utils/documentOperation';
import {
  extractMutationPayload,
  refusedElementsOf,
} from '#apollo/utils/mutationPayload';
import { returnedVersionOf } from '#apollo/utils/returnedVersion';
import type { Settled, SettledFailure } from '#apollo/utils/settleMutation';
import { generateId } from '#utils/generateId';
import { isRecord } from '#utils/isRecord';
import { errorService } from '#services/errorService';
import { LOCAL_WRITES, REFUSED_WRITES } from './localWriteRegistry';
import { lockedOn, type SeenLock } from './seen';
import { UnshownWrites } from './unshownWrites';
import type { LocalEffects } from '#replica/pendingWrite';
import { replicaNow } from '#replica/replicaClock';
import type {
  LocalWriteTable,
  Refusal,
  RefusalSettler,
  RegisteredConflict,
} from './types';
import type { LocalInputs, PendingWrite } from '#replica/pendingWrite';

/** What `send` hands the mutation: a replay reads the same context off its entry. */
export interface LocalWriteSend<
  TVariables extends OperationVariables = OperationVariables,
> {
  variables: TVariables;
  /** `localFirst` is false for a write sent online-only, which never queues. */
  context: { localFirst: boolean; pendingWriteId: string };
  /** Masking applies only to what `mutate` returns; a commit reads the whole answer. */
  update: (cache: ApolloCache, result: { data?: unknown }) => void;
  /** Set for a write the replica holds, whose answer settles in its rows only. */
  fetchPolicy?: 'no-cache';
}

/**
 * What became of a batch sent without some of its places, told by the places it
 * was made with. `dropped` is the row left out at each place, null where none
 * was, and `failures` what each was refused for.
 */
function toldAsMade<TData>(
  settled: Settled<TData>,
  dropped: readonly (string | null)[],
  failures: ReadonlyMap<string, SettledFailure>,
): Settled<TData> {
  if (settled.status === 'failed') return settled;
  const refusedElements = new Map<number, SettledFailure>();
  let sentAt = 0;
  dropped.forEach((rowId, at) => {
    const refusal =
      rowId === null
        ? settled.refusedElements?.get(sentAt++)
        : failures.get(rowId);
    if (refusal) refusedElements.set(at, refusal);
  });
  const [refusedElement] = refusedElements.values();
  return refusedElement
    ? { ...settled, refusedElement, refusedElements }
    : settled;
}

const REPLICA_SEND: { fetchPolicy: 'no-cache' } = { fetchPolicy: 'no-cache' };

/** A write on its way, which a later write to its row or a child of it waits for. */
interface Sending {
  /** Each row it names or makes, and each it goes in order on besides. */
  rowIds: readonly string[];
  mintedIds: readonly string[];
  answered: Promise<Answered>;
}

interface Answered {
  settled: Settled<unknown>;
  data: unknown;
}

/** The replica, while it shows some operations' writes. */
type Replica = LocalEffects & {
  /** Its rows are the phone's own, which no account's writes may change. */
  readonly ownsRows: boolean;
  keep(id: string): boolean;
  uncaptured(write: PendingWrite): boolean;
  landRead(data: unknown): void;
};

/** What a write settles beyond its rows when refused for good, by operation. */
type RefusalTable = Readonly<Record<string, RefusalSettler>>;

/**
 * The changes the server has not taken, from the queue's side: every write
 * reaches its rows through here, shown by the replica once it opens and
 * waiting unshown before. The order of sends, the queue's hold on each write
 * and the versions answers returned are kept here, whichever holds the write.
 */
export class PendingWrites {
  private readonly unshown: UnshownWrites;
  private replica: Replica | null = null;
  private queued = new Set<string>();
  private sending = new Map<string, Sending>();
  /** The newest version answers returned: a row held can lag them. */
  private answeredVersions = new Map<string, number>();

  constructor(
    /** The online tier's entities, which a create reads as it is made. */
    private readonly cache: ApolloCache,
    private readonly table: LocalWriteTable,
    private readonly refusals: RefusalTable = {},
  ) {
    this.unshown = new UnshownWrites(name => name in table);
  }

  get(id: string): PendingWrite | undefined {
    return this.holderOf(id)?.get(id);
  }

  /**
   * The replica takes the writes of the operations it binds, and shows them in
   * its rows. Null hands them back to wait unshown. At launch none waits yet,
   * so the replica is left for the queue's own restore: reconciling it with no
   * writes would undo its held rows' changes only for that restore to make
   * them again.
   */
  setReplica(replica: Replica | null): void {
    if (replica === this.replica) return;
    const handedBack = this.replica?.pending() ?? [];
    this.replica?.clear();
    this.replica = replica;
    const all = [...this.unshown.pending(), ...handedBack];
    const bound = this.queuedShownBy(replica, all);
    this.unshown.restore(all.filter(write => !bound.includes(write)));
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
                cache: this.cache,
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

  /**
   * Shows the write at once where the replica binds it. A write judged from
   * what the person saw is sent at `seen`'s version and compared with its
   * baseline, whatever its input or its capture states.
   */
  begin(
    document: DocumentNode,
    variables: OperationVariables,
    given: LocalInputs = {},
    seen?: SeenLock,
  ): PendingWrite {
    const operationName = operationNameOf(document);
    const local = this.table[operationName];
    if (!local) {
      throw new Error(`No local write is registered for ${operationName}`);
    }
    const effects = this.effectsFor(operationName);
    const sent = seen ? lockedOn(variables, seen.version) : variables;
    const write: PendingWrite = {
      id: generateId(),
      operationName,
      document,
      variables: sent,
      inputs: {
        ...given,
        ...effects.capture(operationName, sent, {
          given,
          cache: this.cache,
        }),
        ...(seen && { baseline: seen.baseline }),
      },
    };
    effects.begin(write);
    return write;
  }

  /**
   * Shows the write at once and sends it once the earlier writes it builds on
   * have answered, or it could reach the server first. A write on a row whose
   * create was refused is refused with it, reporting only the create's
   * failure; one naming other rows too goes without it. `given` is what only
   * the caller knows, `seen` what the person looked at, `online` never queued.
   */
  async send<TData, TVariables extends OperationVariables>(
    document: DocumentNode,
    variables: TVariables,
    settle: (send: LocalWriteSend<TVariables>) => Promise<Settled<TData>>,
    given?: LocalInputs,
    seen?: SeenLock,
    online?: true,
  ): Promise<Settled<TData>> {
    const write = this.begin(document, variables, given, seen);
    const { mintedIds } = queuedSubject({
      mutation: document,
      variables,
      pendingWrite: write,
    });
    mintedIds.forEach(id => unconfirmedCreates.mark(id));
    try {
      return await this.sendMarked(write, variables, settle, mintedIds, online);
    } finally {
      mintedIds.forEach(id => unconfirmedCreates.confirm(id));
    }
  }

  private async sendMarked<TData, TVariables extends OperationVariables>(
    write: PendingWrite,
    variables: TVariables,
    settle: (send: LocalWriteSend<TVariables>) => Promise<Settled<TData>>,
    mintedIds: readonly string[],
    online?: true,
  ): Promise<Settled<TData>> {
    const { document } = write;
    const orderedBy = this.orderOf(write);
    const sentAs = holdsBack({
      mutation: document,
      variables,
      orderedBy,
      pendingWrite: write,
    });
    const named = new Set([
      ...sentAs,
      ...dependencyIdsOf({ mutation: document, variables }),
    ]);
    const rowIds = [...sentAs, ...this.orderedOn(write.id)];
    const earlier = [...this.sending.values()].filter(entry =>
      entry.rowIds.some(id => named.has(id) || rowIds.includes(id)),
    );

    let answer: (answered: Answered) => void = () => undefined;
    const answered = new Promise<Answered>(resolve => {
      answer = resolve;
    });
    this.sending.set(write.id, { rowIds, mintedIds, answered });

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
      const isNarrowed = !!remaining && remaining !== current;
      // It is the write of what it sends, whose answer names rows by place.
      if (isNarrowed) {
        this.holderOf(write.id)?.follow(new Map([[write.id, remaining]]), []);
      }

      let data: unknown;
      const { input } = remaining ?? current;
      const sentAt = replicaNow();
      const settled = await settle({
        variables: this.onAnsweredVersion(
          { mutation: document, variables: { ...variables, input }, orderedBy },
          landed
            .filter(entry => entry.rowIds.some(id => rowIds.includes(id)))
            .map(entry => entry.data ?? entry.settled.data),
        ),
        context: { localFirst: !online, pendingWriteId: write.id },
        update: (_cache, result) => {
          data = result.data;
        },
        ...this.sendPolicyOf(write.id),
      });
      if (settled.status === 'applied') {
        this.noteAnsweredVersion(rowIds, data ?? settled.data);
        this.confirm(write.id, data ?? settled.data, sentAt);
      } else if (settled.status === 'failed') {
        this.drop(write.id);
      }
      outcome = { settled, data };
      if (!isNarrowed) return settled;
      const made = { mutation: document, variables: current };
      // A removal of a row never made has nothing left to take off.
      const failures = new Map<string, SettledFailure>();
      for (const { settled: refusal, mintedIds: minted } of landed) {
        const { failure } = refusal;
        if (!failure || deletesItsSubject(made)) continue;
        minted.forEach(id => failures.set(id, failure));
      }
      return toldAsMade(settled, rowsDropped(made, refusedRows), failures);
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

  /** The ids of the rows whose versions a write raises, named by it or not. */
  raisedBy(id: string): readonly string[] {
    return this.holderOf(id)?.raisedBy(id) ?? [];
  }

  /** The ids of the rows a write goes in order on beyond those it names. */
  orderedOn(id: string): readonly string[] {
    const write = this.get(id);
    const reads = write && this.table[write.operationName]?.reads;
    return [...this.raisedBy(id), ...(reads ? reads(write.inputs) : [])];
  }

  /** What `write` stays in order behind, beyond the rows it names. */
  orderOf(write: PendingWrite): string | undefined {
    return this.table[write.operationName]?.orderedBy?.(write);
  }

  /** The queue holds the write now: a later enqueue may supersede it. */
  markQueued(id: string): void {
    this.queued.add(id);
  }

  /**
   * No server is to have the write, so its rows stand as they show. False
   * where no row shows it, and nothing would hold it.
   */
  keep(id: string): boolean {
    return this.replica?.keep(id) ?? false;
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

  /** The refusal is one the write asks for (`LocalWrite.isAnswer`). */
  isAnswer(
    operationName: string,
    variables: OperationVariables,
    code: string | undefined,
  ): boolean {
    return (
      code !== undefined &&
      this.table[operationName]?.isAnswer?.(variables, code) === true
    );
  }

  conflictOf(operationName: string): RegisteredConflict | undefined {
    return this.table[operationName]?.conflict;
  }

  /** A row read from the server, as the replica holds it where it holds the row. */
  landRead(data: unknown): void {
    this.replica?.landRead(data);
  }

  /** Every change the server has not taken, oldest first in what holds it. */
  pending(): readonly PendingWrite[] {
    return [...this.unshown.pending(), ...(this.replica?.pending() ?? [])];
  }

  /**
   * Writes the queue is to send after all, such as one the person sent back:
   * they show again, each in its place in the order the queue sends them.
   */
  reopen(writes: readonly PendingWrite[], sendOrder: readonly string[]): void {
    writes.forEach(write => this.queued.add(write.id));
    const replica = this.replica;
    const bound = replica
      ? writes.filter(write => replica.binds(write.operationName))
      : [];
    if (replica && bound.length > 0) replica.reopen(bound, sendOrder);
    this.unshown.reopen(
      writes.filter(write => !bound.includes(write)),
      sendOrder,
    );
  }

  /**
   * The server refused a queued write for good: its rows go back to the
   * server's copy, and its `refused` hook settles what lies beyond them, from
   * `refusal`, or the write as it was made when it went out unchanged.
   */
  refuse(id: string, refusal?: Refusal): void {
    const holder = this.holderOf(id);
    this.queued.delete(id);
    const write = holder?.get(id);
    holder?.refuse(id);
    const refused = write ? this.refusals[write.operationName] : undefined;
    if (!write || !refused) return;
    try {
      refused(refusal ?? { variables: write.variables });
    } catch (error) {
      errorService.reportError(error, {
        operation: `Refuse ${write.operationName}`,
      });
    }
  }

  /**
   * The server has it. `data` is its answer, or undefined for a removal it
   * answered gone; `sentAt` is when the request carrying it was sent.
   */
  confirm(id: string, data?: unknown, sentAt?: number): void {
    this.queued.delete(id);
    this.leaveRefusedRows(id, data);
    this.holderOf(id)?.confirm(id, data, sentAt);
  }

  /**
   * A delete of several rows is settled as one of those the server took, so a
   * row it refused comes back with all that was under it.
   */
  private leaveRefusedRows(id: string, data: unknown): void {
    const holder = this.holderOf(id);
    const write = holder?.get(id);
    if (!holder || !write) return;
    const named = { mutation: write.document, variables: write.variables };
    if (!deletesItsSubject(named)) return;
    const { subjectIds } = queuedSubject(named);
    const refused = new Set(
      refusedElementsOf(extractMutationPayload(data), {
        removal: true,
      }).flatMap(({ at }) => subjectIds[at] ?? []),
    );
    if (refused.size === 0) return;
    const taken = withoutSubjects(named, refused);
    if (taken) holder.follow(new Map([[id, taken]]), []);
    else this.drop(id);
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
    this.unshown.mapVariables(moved);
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

  /** The writes a stored queue carries, over rows that show none. */
  restore(writes: readonly PendingWrite[]): void {
    this.queued = new Set(writes.map(write => write.id));
    const replica = this.replica;
    const bound = this.queuedShownBy(replica, writes);
    if (replica) replica.restore(this.captured(replica, bound));
    this.unshown.restore(writes.filter(write => !bound.includes(write)));
  }

  clear(): void {
    this.replica?.clear();
    this.unshown.clear();
    this.queued.clear();
    this.answeredVersions.clear();
  }

  /**
   * The queued writes `replica` shows: an account's wait unshown while the
   * phone owns the rows, which would take them for the phone's own.
   */
  private queuedShownBy(
    replica: Replica | null,
    writes: readonly PendingWrite[],
  ): PendingWrite[] {
    return replica && !replica.ownsRows
      ? writes.filter(write => replica.binds(write.operationName))
      : [];
  }

  /** What holds `operationName`'s writes: the replica, else none shows them. */
  private effectsFor(operationName: string): LocalEffects {
    return this.replica?.binds(operationName) ? this.replica : this.unshown;
  }

  /** A write settles its answer in the rows, never in Apollo's cache. */
  sendPolicyOf(id: string): { fetchPolicy?: 'no-cache' } {
    return this.holderOf(id) ? REPLICA_SEND : {};
  }

  /** What holds the write `id`, if anything does. */
  private holderOf(id: string): LocalEffects | undefined {
    if (this.replica?.holds(id)) return this.replica;
    return this.unshown.holds(id) ? this.unshown : undefined;
  }

  private followGone(
    carried: ReadonlyMap<string, OperationVariables>,
    gone: readonly string[],
  ): void {
    gone.forEach(id => this.queued.delete(id));
    for (const effects of [this.replica, this.unshown]) {
      effects?.follow(
        carried,
        gone.filter(id => effects.holds(id)),
      );
    }
  }

  /** Each row the answer returned, so a later write on any of them sends it. */
  private noteAnsweredVersion(rowIds: readonly string[], data: unknown): void {
    for (const rowId of rowIds) {
      const returned = returnedVersionOf(data, rowId);
      if (returned !== undefined) this.answeredVersions.set(rowId, returned);
    }
  }

  /**
   * The write at the newest version answers returned of each row it states,
   * those of the writes it waited `behind` among them. Versions only rise.
   */
  private onAnsweredVersion<TVariables extends OperationVariables>(
    write: {
      mutation: DocumentNode;
      variables: TVariables;
      orderedBy: string | undefined;
    },
    behind: readonly unknown[],
  ): TVariables {
    const { variables } = write;
    const input = restatedVersions(write, (rowId, lock) =>
      Math.max(
        lock,
        this.answeredVersions.get(rowId) ?? lock,
        ...behind.map(data => returnedVersionOf(data, rowId) ?? lock),
      ),
    );
    return input === undefined || input === variables.input
      ? variables
      : { ...variables, input };
  }
}

const instances = new WeakMap<ApolloCache, PendingWrites>();

/** The cache's pending writes; a new client starts with none. */
export function pendingWritesOf(cache: ApolloCache): PendingWrites {
  const known = instances.get(cache);
  if (known) return known;
  const created = new PendingWrites(cache, LOCAL_WRITES, REFUSED_WRITES);
  instances.set(cache, created);
  return created;
}

/** Shows the open replica's writes through `cache`'s pending writes (`restoreReplica`). */
export const showReplicaIn =
  (cache: ApolloCache) =>
  (replica: Replica | null): void => {
    pendingWritesOf(cache).setReplica(replica);
  };
