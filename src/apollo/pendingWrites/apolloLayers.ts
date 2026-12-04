import type { ApolloCache, OperationVariables } from '@apollo/client';
import { orderAnswer } from '#apollo/links/answerOrderingLink';
import { errorService } from '#services/errorService';
import { isRecord } from '#utils/isRecord';
import type { LocalEffects } from '#replica/pendingWrite';
import { readFenceOf } from './readFence';
import type { LocalWriteTable } from './types';
import type { LocalInputs, PendingWrite } from '#replica/pendingWrite';

const REBUILD_WINDOW_MS = 50;

/**
 * The changes the server has not taken, held as optimistic layers over its
 * data: the root stays what the server said, so a refused write is just
 * dropped. Layers under one id form a generation, and a rebuild swaps it for
 * one layer of every write in order, since a layer's copy of a row hides the
 * root's later changes to it (`pendingLayerProbe.test.ts`).
 */
export class ApolloLayers implements LocalEffects {
  private writes: PendingWrite[] = [];
  /** Answered writes waiting on the reads in flight, with their answers. */
  private readonly awaitingReads = new Map<string, unknown>();
  private generation = 0;
  private applying = false;
  private rebuildOwed = false;
  private layered = false;

  constructor(
    private readonly cache: ApolloCache,
    private readonly table: LocalWriteTable,
  ) {}

  /** A layer's own write is running, not a write to the server's data. */
  get isApplying(): boolean {
    return this.applying;
  }

  binds(operationName: string): boolean {
    return operationName in this.table;
  }

  holds(id: string): boolean {
    return this.writes.some(write => write.id === id);
  }

  get(id: string): PendingWrite | undefined {
    return this.writes.find(write => write.id === id);
  }

  pending(): readonly PendingWrite[] {
    return this.writes;
  }

  capture(operationName: string, variables: OperationVariables): LocalInputs {
    return this.table[operationName]?.capture?.(this.cache, variables) ?? {};
  }

  /** Never inside `cache.batch`, which undoes a layer added in its `update`. */
  begin(write: PendingWrite): void {
    this.writes.push(write);
    this.layered = true;
    this.cache.recordOptimisticTransaction(
      layer => this.applyAll(layer, [write]),
      this.layerId(),
    );
  }

  amend(id: string, inputs: LocalInputs): void {
    this.writes = this.writes.map(write =>
      write.id === id
        ? { ...write, inputs: { ...write.inputs, ...inputs } }
        : write,
    );
    this.rebuild();
  }

  /**
   * It commits once the reads in flight now have landed: one may hold state
   * from before it. Its layer shows the answer meanwhile, as `apply` expects a
   * root without it.
   */
  confirm(id: string, data?: unknown): void {
    const write = this.get(id);
    if (!write) return;
    const fence = readFenceOf(this.cache);
    if (fence.isClear) {
      this.commit(write, data, false);
      return;
    }
    this.awaitingReads.set(id, data);
    this.scheduleRebuild();
    void fence.passed().then(() => {
      if (this.get(id)) this.commit(write, data, true);
    });
  }

  refuse(id: string): void {
    const write = this.get(id);
    if (!write) return;
    try {
      this.table[write.operationName]?.refused?.(this.cache, write);
    } catch (error) {
      errorService.reportError(error, {
        operation: `Refuse ${write.operationName}`,
      });
    }
    this.drop(id);
  }

  drop(id: string): void {
    if (!this.remove(id)) return;
    this.rebuild();
  }

  reopen(writes: readonly PendingWrite[]): void {
    this.writes = [...this.writes, ...writes];
    this.rebuild();
  }

  mapVariables(move: (write: PendingWrite) => OperationVariables): void {
    this.writes = this.writes.map(write => ({
      ...write,
      variables: move(write),
    }));
    this.rebuild();
  }

  follow(
    carried: ReadonlyMap<string, OperationVariables>,
    gone: readonly string[],
  ): void {
    gone.forEach(id => this.remove(id));
    this.writes = this.writes.map(write => ({
      ...write,
      variables: carried.get(write.id) ?? write.variables,
    }));
    this.rebuild();
  }

  restore(writes: readonly PendingWrite[]): void {
    this.writes = [...writes];
    this.rebuild();
  }

  clear(): void {
    this.writes = [];
    this.awaitingReads.clear();
    this.rebuild();
  }

  /**
   * After the batch the server's answer is written in, which undoes a layer
   * change, and shared by every answer that lands in the window, as a rebuild
   * costs each pending write. Pending values hold meanwhile; only what the
   * server changed around them lags.
   */
  scheduleRebuild(): void {
    if (!this.layered || this.rebuildOwed) return;
    this.rebuildOwed = true;
    setTimeout(() => {
      if (this.rebuildOwed) this.rebuild();
    }, REBUILD_WINDOW_MS);
  }

  rebuild(): void {
    this.rebuildOwed = false;
    const hadLayers = this.layered;
    if (this.writes.length === 0 && !hadLayers) return;
    const previous = this.layerId();
    this.generation += 1;
    this.layered = this.writes.length > 0;
    if (!this.layered) {
      this.cache.removeOptimistic(previous);
      return;
    }
    // Apollo runs `update` over the old layers, and again over the root as they
    // are removed. Only the second is kept, so the first is skipped.
    let runs = 0;
    this.cache.batch({
      optimistic: this.layerId(),
      removeOptimistic: previous,
      update: layer => {
        runs += 1;
        if (runs > 1 || !hadLayers) this.applyAll(layer, this.writes);
      },
    });
    // A cache reset took the old layers, so nothing ran it a second time.
    if (hadLayers && runs === 1) {
      this.cache.recordOptimisticTransaction(
        layer => this.applyAll(layer, this.writes),
        this.layerId(),
      );
    }
  }

  private layerId(): string {
    return `pending:${this.generation}`;
  }

  private remove(id: string): boolean {
    this.awaitingReads.delete(id);
    const kept = this.writes.filter(write => write.id !== id);
    const removed = kept.length < this.writes.length;
    this.writes = kept;
    return removed;
  }

  private applyAll(layer: ApolloCache, writes: readonly PendingWrite[]): void {
    this.applying = true;
    for (const write of writes) {
      try {
        if (this.awaitingReads.has(write.id)) {
          this.writeAnswered(
            layer,
            write,
            this.awaitingReads.get(write.id),
            true,
          );
        } else {
          this.table[write.operationName]?.apply(layer, write);
        }
      } catch (error) {
        errorService.reportError(error, {
          operation: `Apply ${write.operationName}`,
        });
      }
    }
    this.applying = false;
  }

  /** What an answered write leaves, in the root or in a layer over it. */
  private writeAnswered(
    cache: ApolloCache,
    write: PendingWrite,
    data: unknown,
    readsLanded: boolean,
  ): void {
    const local = this.table[write.operationName];
    if (data === undefined) {
      local?.apply(cache, write);
      return;
    }
    if (readsLanded) writeAnswerAgain(cache, write, data);
    local?.commit?.(cache, write, data);
  }

  private commit(
    write: PendingWrite,
    data: unknown,
    readsLanded: boolean,
  ): void {
    this.cache.batch({
      optimistic: false,
      update: root => {
        try {
          this.writeAnswered(root, write, data, readsLanded);
        } catch (error) {
          errorService.reportError(error, {
            operation: `Commit ${write.operationName}`,
          });
        }
      },
    });
    this.remove(write.id);
    this.scheduleRebuild();
  }
}

/**
 * A read that landed while the write waited may have put a row back as it was
 * before the write. Written again, the answer restores it; ordered, it leaves a
 * row a later change has moved past.
 */
function writeAnswerAgain(
  cache: ApolloCache,
  write: PendingWrite,
  data: unknown,
): void {
  const answer: unknown = JSON.parse(JSON.stringify(data));
  if (!isRecord(answer)) return;
  orderAnswer(cache, write.document, write.variables, answer);
  cache.writeQuery({
    id: 'ROOT_MUTATION',
    query: write.document,
    variables: write.variables,
    data: answer,
  });
  cache.modify({
    id: 'ROOT_MUTATION',
    fields: (_value, { DELETE }) => DELETE,
  });
}
