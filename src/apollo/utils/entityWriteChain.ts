import type { ApolloCache } from '@apollo/client';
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
 * Sends once every earlier write through here settles, at the `version` the
 * cache then holds: two writes in one round trip must not both send N. Only the
 * send waits, and a queued write settles at once, as the queue rebases its own.
 */
export function chainEntityWrite<T>(
  cache: ApolloCache,
  entity: EntityKey,
  send: (version: number | undefined) => Promise<T>,
): Promise<T> {
  const id = cache.identify(entity);
  if (!id) return send(undefined);
  const chains = tails.get(cache) ?? new Map<string, Promise<void>>();
  tails.set(cache, chains);

  const run = () => send(cachedVersion(cache, id, entity.__typename));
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
