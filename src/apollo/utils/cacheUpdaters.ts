import type { ApolloCache, Cache, Reference } from '@apollo/client';
import { InMemoryCache } from '@apollo/client';
import type { ModifierDetails } from '@apollo/client/cache';
import { isRecord } from '#utils/isRecord';
import { serializeError } from '#utils/errorSerialization';
import { logger } from '#utils/environment';
import { meCacheId } from './meCacheId';

/**
 * Drops the retain `writeFragment`/`writeQuery` adds per explicitly written id;
 * kept, the entity is a root `gc()` skips and `extract()` pins under
 * `__META.extraRootIds` for `restore()` to re-retain on the next launch.
 */
export function releaseEntity(cache: ApolloCache, cacheId: string): void {
  if (!(cache instanceof InMemoryCache)) return;
  // Each explicit write retains once, so an entity written across several
  // fragments holds several. `release` returns the remaining count; stopping at
  // the first would leave it a retained root, which is what `gc()` skips.
  let retained = cache.release(cacheId);
  while (retained > 0) {
    retained = cache.release(cacheId);
  }
}

/** Evict one entity, drop its retains and gc. False when the id is unknown. */
function evictEntity(
  cache: ApolloCache,
  typename: string,
  id: string,
): boolean {
  const cacheId = cache.identify({ __typename: typename, id });
  if (!cacheId) return false;
  cache.evict({ id: cacheId });
  releaseEntity(cache, cacheId);
  cache.gc();
  return true;
}

function identifyParent(
  cache: ApolloCache,
  typename: string,
  id: string,
): string | undefined {
  const cacheId = cache.identify({ __typename: typename, id });
  if (!cacheId) {
    logger.warn(`Parent entity not found in cache: ${typename}:${id}`);
  }
  return cacheId;
}

function tryModify(
  cache: ApolloCache,
  label: string,
  options: Cache.ModifyOptions,
): boolean {
  try {
    return cache.modify(options);
  } catch (error) {
    logger.warn(`Cache update failed for ${label}:`, serializeError(error));
    return false;
  }
}

/**
 * A Connection field value inside `cache.modify`. Apollo wraps field values as
 * `Reference | AsStoreObject<T>`, so the optional `__ref` keeps this structurally
 * compatible with `Reference`.
 */
export type ConnectionData = {
  edges?: ReadonlyArray<{ node: Reference }>;
  totalCount?: number;
  readonly __ref?: string;
};

/** What a modifier receives: a field the server returned as `null` is stored as `null`. */
type StoredConnection = ConnectionData | null | undefined;

type InsertPosition = 'start' | 'end';

export interface AddToConnectionOptions {
  /** Where the new edge goes (default: 'start') */
  position?: InsertPosition;
  /**
   * Leave a cached variant untouched, matched on its `storeFieldName`. A
   * `cache.modify` write fans out across every `keyArgs` variant of the field,
   * so this is how a variant the new item doesn't belong to opts out.
   */
  skipStoreField?: (storeFieldName: string) => boolean;
}

interface RemoveOptions {
  /** Evict the entity itself (and gc) rather than only dropping its edge. */
  evictItem?: boolean;
}

/**
 * Apollo serializes a `storeFieldName`'s args two ways, `itemsConnection:{…}`
 * (array `keyArgs`) or `things({…})` (none), so the FIRST delimiter decides
 * (`cacheShapes.library.test.ts`).
 */
function storeFieldArgs(storeFieldName: string): string | null {
  const paren = storeFieldName.indexOf('(');
  const colon = storeFieldName.indexOf(':');

  if (paren !== -1 && (colon === -1 || paren < colon)) {
    const end = storeFieldName.lastIndexOf(')');
    if (end <= paren) return null;
    return storeFieldName.slice(paren + 1, end) || null;
  }
  if (colon !== -1) return storeFieldName.slice(colon + 1) || null;
  return null;
}

type ParsedStoreFieldArgs =
  | { args: Record<string, unknown> }
  | { unparseable: true }
  | null;

/** Null for a variant without arguments; `unparseable` when they are not JSON. */
function parseStoreFieldArgs(storeFieldName: string): ParsedStoreFieldArgs {
  const raw = storeFieldArgs(storeFieldName);
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { unparseable: true };
  }
  if (!isRecord(parsed)) return null;
  return { args: parsed };
}

function isActiveFilter(value: unknown): boolean {
  return (
    value !== null &&
    value !== undefined &&
    value !== '' &&
    !(Array.isArray(value) && value.length === 0)
  );
}

/**
 * The unfiltered variant always takes the write; a filtered one only when
 * `equals` matches its every active filter. Anything else skips: a missing row
 * heals on the next read, a misplaced one does not.
 */
export function skipUnmatchedFilterVariants(
  equals: Record<string, unknown>,
): (storeFieldName: string) => boolean {
  return storeFieldName => {
    const parsed = parseStoreFieldArgs(storeFieldName);
    if (!parsed) return false;
    if ('unparseable' in parsed) return true;
    const { filters } = parsed.args;
    if (!filters || typeof filters !== 'object') return false;
    return Object.entries(filters).some(
      ([key, value]) =>
        isActiveFilter(value) && (!(key in equals) || equals[key] !== value),
    );
  };
}

/** What a cached variant was read with for `key`: in its `filters`, else top-level. */
export function variantArgument(storeFieldName: string, key: string): unknown {
  const parsed = parseStoreFieldArgs(storeFieldName);
  if (!parsed || 'unparseable' in parsed) return undefined;
  const { filters } = parsed.args;
  return isRecord(filters) && key in filters ? filters[key] : parsed.args[key];
}

/** A variant read with no filter and no order: every row, in the client's order. */
export function isUnfilteredVariant(storeFieldName: string): boolean {
  const parsed = parseStoreFieldArgs(storeFieldName);
  if (!parsed) return true;
  if ('unparseable' in parsed) return false;
  const { filters, orderBy } = parsed.args;
  const filtered =
    isRecord(filters) && Object.values(filters).some(isActiveFilter);
  return !filtered && !isActiveFilter(orderBy);
}

/**
 * The entity as the cache holds it: merging a response object over it stores
 * nested entities inline, cut off from their records. Only an entity the cache
 * lacks is written from the object.
 */
/** What an edge is built from: without `__typename` there is no reference. */
type ConnectionItem = { __typename: string; id: string };

function entityRef(
  newItem: ConnectionItem,
  { toReference, canRead }: ModifierDetails,
) {
  const ref = toReference(newItem);
  return ref && canRead(ref) ? ref : toReference(newItem, true);
}

/**
 * Edge typename assumes Relay (`Foo` → `FooEdge`); anything else is wrong
 * silently. `totalCount` moves only where the record already holds one, so an
 * add never introduces a count a query then reads as a cache hit.
 */
function addEdgeModifier<T extends ConnectionItem>(
  newItem: T,
  itemTypename: string,
  { position = 'start', skipStoreField }: AddToConnectionOptions,
) {
  return (existing: StoredConnection, details: ModifierDetails) => {
    const { readField, storeFieldName } = details;
    // Every "leave alone" path returns `existing` as is: Apollo reads an
    // `undefined` over a stored `null` as a delete.
    if (skipStoreField?.(storeFieldName)) return existing;
    const newItemRef = entityRef(newItem, details);
    if (!newItemRef) return existing;

    const edges = existing?.edges ?? [];
    if (edges.some(edge => readField('id', edge.node) === newItem.id)) {
      return existing;
    }

    const newEdge = {
      __typename: `${itemTypename}Edge`,
      node: newItemRef,
      cursor: '',
    };
    const totalCount = existing?.totalCount;
    return {
      ...existing,
      edges: position === 'start' ? [newEdge, ...edges] : [...edges, newEdge],
      ...(typeof totalCount === 'number' && { totalCount: totalCount + 1 }),
    };
  };
}

function removeEdgeModifier(itemId: string, onRemoved: () => void) {
  return (existing: StoredConnection, { readField }: ModifierDetails) => {
    const edges = existing?.edges ?? [];
    const kept = edges.filter(edge => readField('id', edge.node) !== itemId);
    if (kept.length === edges.length) return existing;
    onRemoved();
    const totalCount = existing?.totalCount;
    return {
      ...existing,
      edges: kept,
      ...(typeof totalCount === 'number' && {
        totalCount: Math.max(0, totalCount - 1),
      }),
    };
  };
}

/**
 * Add an item to a Query root Connection field. `cache.modify` fires for EVERY
 * cached `keyArgs` variant, so an item whose membership depends on filters or
 * orderBy needs `skipStoreField` or a refetch.
 */
export function createAddToQueryConnectionUpdater<T extends ConnectionItem>(
  fieldName: string,
  itemTypename: string,
) {
  return (
    cache: ApolloCache,
    newItem: T,
    options: AddToConnectionOptions = {},
  ): boolean =>
    tryModify(cache, `adding to ${fieldName}`, {
      fields: { [fieldName]: addEdgeModifier(newItem, itemTypename, options) },
    });
}

/**
 * Add an item to a connection on the signed-in user's record (`Query.me`),
 * where the caller's own collections live. A cache that has not read `me`
 * holds none of them, so it takes nothing.
 */
export function createAddToMeConnectionUpdater<T extends ConnectionItem>(
  fieldName: string,
  itemTypename: string,
) {
  return (
    cache: ApolloCache,
    newItem: T,
    options: AddToConnectionOptions = {},
  ): boolean => {
    const id = meCacheId(cache);
    if (!id) return false;
    return tryModify(cache, `adding to User.${fieldName}`, {
      id,
      fields: { [fieldName]: addEdgeModifier(newItem, itemTypename, options) },
    });
  };
}

/**
 * `evictItem: true` also evicts the entity and gcs; the edge goes either way,
 * as a delete response's `{ id }` stub re-creates the entity and a dangling
 * edge then resolves to a row missing every field.
 */
export function createRemoveFromQueryConnectionUpdater(
  fieldName: string,
  typename: string,
) {
  return (
    cache: ApolloCache,
    itemId: string,
    { evictItem = false }: RemoveOptions = {},
  ): boolean => {
    try {
      let removed = false;
      cache.modify({
        fields: {
          [fieldName]: removeEdgeModifier(itemId, () => {
            removed = true;
          }),
        },
      });
      if (evictItem) return evictEntity(cache, typename, itemId) || removed;
      return removed;
    } catch (error) {
      logger.warn(
        `Cache update failed for removing from ${fieldName}:`,
        serializeError(error),
      );
      return false;
    }
  };
}

/** {@link createRemoveFromQueryConnectionUpdater} for a connection on `Query.me`. */
export function createRemoveFromMeConnectionUpdater(
  fieldName: string,
  typename: string,
) {
  return (
    cache: ApolloCache,
    itemId: string,
    { evictItem = false }: RemoveOptions = {},
  ): boolean => {
    try {
      const id = meCacheId(cache);
      let removed = false;
      if (id) {
        cache.modify({
          id,
          fields: {
            [fieldName]: removeEdgeModifier(itemId, () => {
              removed = true;
            }),
          },
        });
      }
      if (evictItem) return evictEntity(cache, typename, itemId) || removed;
      return removed;
    } catch (error) {
      logger.warn(
        `Cache update failed for removing from User.${fieldName}:`,
        serializeError(error),
      );
      return false;
    }
  };
}

/**
 * With `keyArgs` (`Pantry.itemsConnection` on `['filters','orderBy']`),
 * `cache.modify` runs for EVERY cached variant and `position` ignores each
 * one's `orderBy`: scope it with `skipStoreField`.
 */
export function createAddToParentConnectionUpdater<T extends ConnectionItem>(
  parentTypename: string,
  connectionField: string,
  itemTypename: string,
) {
  return (
    cache: ApolloCache,
    parentId: string,
    newItem: T,
    options: AddToConnectionOptions = {},
  ): boolean => {
    const id = identifyParent(cache, parentTypename, parentId);
    if (!id) return false;
    return tryModify(cache, `adding to ${parentTypename}.${connectionField}`, {
      id,
      fields: {
        [connectionField]: addEdgeModifier(newItem, itemTypename, options),
      },
    });
  };
}

/**
 * The two modes of {@link createRemoveFromQueryConnectionUpdater}. Reports
 * whether an edge was removed, so a paired counter moves only on a real
 * change; with `evictItem`, also whether the entity was.
 */
export function createRemoveFromParentConnectionUpdater(
  parentTypename: string,
  connectionField: string,
  itemTypename: string,
) {
  return (
    cache: ApolloCache,
    parentId: string,
    itemId: string,
    { evictItem = false }: RemoveOptions = {},
  ): boolean => {
    try {
      const id = identifyParent(cache, parentTypename, parentId);
      let removed = false;
      if (id) {
        cache.modify({
          id,
          fields: {
            [connectionField]: removeEdgeModifier(itemId, () => {
              removed = true;
            }),
          },
        });
      }
      if (evictItem) return evictEntity(cache, itemTypename, itemId) || removed;
      return removed;
    } catch (error) {
      logger.warn(
        `Cache update failed for removing from ${parentTypename}.${connectionField}:`,
        serializeError(error),
      );
      return false;
    }
  };
}

/** Evict one entity, release its retains and gc; use instead of evict + gc. */
export function safeEvict(
  cache: ApolloCache,
  typename: string,
  itemId: string,
): void {
  try {
    evictEntity(cache, typename, itemId);
  } catch (error) {
    logger.warn(
      `Cache eviction failed for ${typename}:${itemId}:`,
      serializeError(error),
    );
  }
}

/**
 * When a create resolves to an EXISTING row, evicts the client-id entity so its
 * dangling edge drops. `clientId` MUST come off the mutation's own `variables`,
 * never a shared ref, so overlapping creates hold.
 */
export function adoptServerEntityId(
  cache: ApolloCache,
  typename: string,
  serverId: string | null | undefined,
  clientId: string | null | undefined,
): void {
  if (serverId && clientId && serverId !== clientId) {
    safeEvict(cache, typename, clientId);
  }
}

/** Evict several entities, releasing each one's retains, with a single gc pass. */
export function safeEvictMany(
  cache: ApolloCache,
  items: ReadonlyArray<{ typename: string; id: string }>,
): void {
  try {
    for (const { typename, id } of items) {
      const cacheId = cache.identify({ __typename: typename, id });
      if (cacheId) {
        cache.evict({ id: cacheId });
        releaseEntity(cache, cacheId);
      }
    }
    cache.gc();
  } catch (error) {
    logger.warn('Batch cache eviction failed:', serializeError(error));
  }
}
