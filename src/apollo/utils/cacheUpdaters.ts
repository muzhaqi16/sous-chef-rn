import type { ApolloCache, Cache, Reference } from '@apollo/client';
import { InMemoryCache } from '@apollo/client';
import type { ModifierDetails } from '@apollo/client/cache';
import { serializeError } from '#utils/errorSerialization';
import { logger } from '#utils/environment';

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
 * Removes an item from a connection on its parent. Reports whether an edge was
 * removed, so a paired counter moves only on a real change. `evictItem: true`
 * also evicts the entity and gcs, and reports whether it was; the edge goes
 * either way, as a delete response's `{ id }` stub re-creates the entity and a
 * dangling edge then resolves to a row missing every field.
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
