import type { ApolloClient } from '@apollo/client';
import type { ReplicaScope } from '#replica/localReplica';
import type {
  SyncPageStatus,
  SyncScopeKind,
} from '#graphql/generated/schemaTypes';

export interface FeedScopeCursor {
  id: string;
  /** Null when no position is held, which a pull answers `RESYNC_REQUIRED`. */
  cursor: string | null;
  /** Asked for by a poke: what the pull adds arrived while the app was connected. */
  poked?: boolean;
}

/** One of this device's writes that reached a row. */
export interface FeedApplied {
  operationId: string;
  entityType: string;
  entityId: string;
  version: number | null;
}

/** A scope's page, landed by `apply`. */
export interface FeedPage {
  scopeId: string;
  status: SyncPageStatus;
  cursor: string | null;
  hasMore: boolean;
  applied: readonly FeedApplied[];
  /** Lands the rows and takes out the removed, the position with them. */
  apply(): void;
}

/** A scope read in full. `cursor` was taken before any of its rows. */
export interface FeedSnapshot {
  scopeId: string;
  status: SyncPageStatus;
  cursor: string | null;
  /** Makes the scope's server rows exactly these. */
  replace(): void;
}

export type FeedAnswer<T> =
  | { data: T; error?: undefined }
  | { data?: undefined; error: unknown };

/**
 * A full read: the scopes it finished, and why it stopped short when it did.
 * A scope it does not give stays owed.
 */
export interface SnapshotsAnswer {
  data: readonly FeedSnapshot[];
  error?: unknown;
}

/** What one scope kind supplies; a kind with none is ignored. */
export interface FeedAdapter {
  readonly kind: SyncScopeKind;
  pull(
    client: ApolloClient,
    scopes: readonly FeedScopeCursor[],
  ): Promise<FeedAnswer<readonly FeedPage[]>>;
  /**
   * Reads scopes in full, as many as a pull names, in one batch of calls,
   * asking `mayAsk` before each page. A scope the answer leaves out stays owed.
   */
  snapshots(
    client: ApolloClient,
    scopeIds: readonly string[],
    mayAsk?: () => boolean,
  ): Promise<SnapshotsAnswer>;
  /**
   * What the first screen shows of this kind, asked for as a session starts,
   * ahead of the reach: the rows' landing, or null for none. The feed's own
   * read of the scope still follows.
   */
  readFirst?(
    client: ApolloClient,
    mayAsk: () => boolean,
  ): Promise<(() => void) | null>;
  /** Removes the scope's rows and position from the device. */
  evict(scopeId: string): void;
  /** Whether the device holds any of the scope's rows, its own creates included. */
  holds(scopeId: string): boolean;
  /** The scope on screen, which reads in full ahead of the rest. */
  isOnScreen(scopeId: string): boolean;
  /**
   * A scope no first screen waits on: read in full after the pass while the
   * host is idle, unless a read of it is asked for by name. A kind that has it
   * has its reach read after the other kinds' rows at a session's start.
   */
  fillsLater?(scopeId: string): boolean;
  /** The kind's tables and mutators where the local replica holds it. */
  readonly replica?: ReplicaScope;
  /** Each read of the whole reach: the scopes of this kind the person reaches. */
  reached?(scopeIds: readonly string[]): void;
}

/** A scope the person reaches, by its id and the feed's name for its kind. */
export interface ReachedScope {
  readonly id: string;
  readonly kind: string;
}

/** What a reach change made on another device brought and took away. */
export interface ReachChange {
  readonly gained: readonly ReachedScope[];
  readonly dropped: readonly ReachedScope[];
}
