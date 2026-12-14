/**
 * How launch's restore of the replica went: `failed` where not even a store
 * in memory opened, so the scopes it holds cannot show. Watched, so what reads
 * it renders again when a later open succeeds.
 */
type ReplicaStatus = 'unopened' | 'open' | 'failed';

let status: ReplicaStatus = 'unopened';
const watchers = new Set<() => void>();

export const replicaStatus = (): ReplicaStatus => status;

export function watchReplicaStatus(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
}

export function setReplicaStatus(next: ReplicaStatus): void {
  if (next === status) return;
  status = next;
  watchers.forEach(watcher => {
    watcher();
  });
}
