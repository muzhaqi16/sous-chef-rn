import type { OperationVariables } from '@apollo/client';
import {
  inSendOrder,
  type LocalEffects,
  type LocalInputs,
  type PendingWrite,
} from '#replica/pendingWrite';

/**
 * The writes no replica shows, before it opens or where it did not: each
 * waits in the queue alone and shows nowhere, and the replica takes them over
 * once it opens (`PendingWrites.setReplica`).
 */
export class UnshownWrites implements LocalEffects {
  private writes: PendingWrite[] = [];

  constructor(private readonly bound: (operationName: string) => boolean) {}

  binds(operationName: string): boolean {
    return this.bound(operationName);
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

  capture(): LocalInputs {
    return {};
  }

  begin(write: PendingWrite): void {
    this.writes = [...this.writes, write];
  }

  amend(id: string, inputs: LocalInputs): void {
    this.writes = this.writes.map(write =>
      write.id === id
        ? { ...write, inputs: { ...write.inputs, ...inputs } }
        : write,
    );
  }

  raisedBy(): readonly string[] {
    return [];
  }

  confirm(id: string): void {
    this.drop(id);
  }

  refuse(id: string): void {
    this.drop(id);
  }

  drop(id: string): void {
    this.writes = this.writes.filter(write => write.id !== id);
  }

  reopen(writes: readonly PendingWrite[], sendOrder: readonly string[]): void {
    this.writes = inSendOrder(this.writes, writes, sendOrder);
  }

  mapVariables(move: (write: PendingWrite) => OperationVariables): void {
    this.writes = this.writes.map(write => ({
      ...write,
      variables: move(write),
    }));
  }

  follow(
    carried: ReadonlyMap<string, OperationVariables>,
    gone: readonly string[],
  ): void {
    this.writes = this.writes
      .filter(write => !gone.includes(write.id))
      .map(write => ({
        ...write,
        variables: carried.get(write.id) ?? write.variables,
      }));
  }

  restore(writes: readonly PendingWrite[]): void {
    this.writes = [...writes];
  }

  clear(): void {
    this.writes = [];
  }
}
