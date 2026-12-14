import { FEATURE_FEED_ADAPTERS } from '#features/registry.feed';
import type { SyncScopeKind } from '#graphql/generated/schemaTypes';
import type { ReplicaScope } from '#replica/localReplica';
import type { FeedAdapter } from './types';

/** One entry per scope kind this build handles. */
export const FEED_ADAPTERS: readonly FeedAdapter[] = FEATURE_FEED_ADAPTERS;

/** The kinds the feed follows: the server lists and pokes only a kind it is asked for. */
export const FEED_KINDS: readonly SyncScopeKind[] = FEED_ADAPTERS.map(
  ({ kind }) => kind,
);

/** The scopes the local replica holds, one per kind that declares its tables. */
export const REPLICA_SCOPES: readonly ReplicaScope[] = FEED_ADAPTERS.flatMap(
  ({ replica }) => (replica ? [replica] : []),
);

const BY_KIND: ReadonlyMap<string, FeedAdapter> = new Map(
  FEED_ADAPTERS.map(adapter => [adapter.kind, adapter]),
);

/** A string: a newer server can name a kind this build's enum does not hold. */
export const adapterOfKind = (kind: string): FeedAdapter | undefined =>
  BY_KIND.get(kind);
