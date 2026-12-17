import type { ApolloCache } from '@apollo/client';
import type { RowTable } from '#replica/rowTables';
import { heldRow } from '#replica/useRow';
import { isRecord } from '#utils/isRecord';
import type { EntityKey, Typename } from './entityKey';
import { fieldsFragment } from './fieldsFragment';

// Per cache, so a client torn down with a write in flight holds up no other.
const tails = new WeakMap<ApolloCache, Map<string, Promise<void>>>();

const noop = () => {};

const cachedVersion = (
  cache: ApolloCache,
  id: string,
  typename: string,
): number | undefined => {
  const held: unknown = cache.readFragment({
    id,
    fragment: fieldsFragment(typename, 'version'),
  });
  return isRecord(held) && typeof held.version === 'number'
    ? held.version
    : undefined;
};

/** The `version` the cache holds for a row. */
export function readVersion(
  cache: ApolloCache,
  entity: EntityKey,
): number | undefined {
  const id = cache.identify(entity);
  return id ? cachedVersion(cache, id, entity.__typename) : undefined;
}

/**
 * An online write of a row the feed keeps, sent once every earlier one through
 * here settles, at the newest version the device holds: the last answer's,
 * which only Apollo has until the feed catches up, or the row's. A row it does
 * not hold fails unsent.
 */
export function chainEntityWrite<TRow extends { version: number }, T>(
  cache: ApolloCache,
  entity: EntityKey,
  table: RowTable<TRow, unknown>,
  send: (version: number) => Promise<T>,
): Promise<T> {
  const id = cache.identify(entity);
  if (!id) return Promise.reject(new UnreadVersionError(entity.__typename));
  const chains = tails.get(cache) ?? new Map<string, Promise<void>>();
  tails.set(cache, chains);

  const run = () => {
    const answered = cachedVersion(cache, id, entity.__typename);
    const held = heldRow(table, entity.id)?.version;
    return answered === undefined && held === undefined
      ? Promise.reject(new UnreadVersionError(entity.__typename))
      : send(Math.max(answered ?? 0, held ?? 0));
  };
  const previous = chains.get(id);
  const sent = previous ? previous.then(run) : run();
  const tail = sent.then(noop, noop);
  chains.set(id, tail);
  void tail.then(() => {
    if (chains.get(id) === tail) chains.delete(id);
  });
  return sent;
}

/** An edit of a row whose version the device does not hold. */
export class UnreadVersionError extends Error {
  constructor(typename: Typename) {
    super(`${typename}: no held version to state on this edit`);
    this.name = 'UnreadVersionError';
  }
}
