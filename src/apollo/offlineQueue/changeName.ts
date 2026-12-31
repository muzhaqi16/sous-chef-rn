import type { ApolloCache } from '@apollo/client';
import { fieldsFragment } from '#apollo/utils/fieldsFragment';
import { isRecord } from '#utils/isRecord';
import { heldReplicaWrites } from '#replica/heldReplica';
import { queuedSubject, subjectTypeOf } from './queuedSubject';
import type { QueuedMutation } from './types';

const stringIn = (source: unknown, field: string): string | undefined => {
  if (!isRecord(source)) return undefined;
  const value = source[field];
  return typeof value === 'string' && value !== '' ? value : undefined;
};

const nameIn = (source: unknown): string | undefined =>
  stringIn(source, 'itemName') ?? stringIn(source, 'name');

/**
 * What the person calls the row a change was to: the name it was given when
 * made, else from the change or the row it changed; a change to several rows
 * names each. The toast and the list of changes not saved both say it.
 */
export function nameOfChange({
  name,
  pendingWrite,
  variables,
}: Pick<QueuedMutation, 'name' | 'pendingWrite' | 'variables'>):
  | string
  | undefined {
  if (name) return name;
  const inputs = pendingWrite?.inputs;
  for (const source of [
    inputs?.fields,
    inputs?.row,
    inputs?.baseline,
    variables.input,
  ]) {
    const named = nameIn(source);
    if (named) return named;
  }
  const rows: unknown = inputs?.rows;
  const names = Array.isArray(rows)
    ? rows.flatMap((row: unknown) => nameIn(row) ?? [])
    : [];
  return names.length > 0 ? names.join(', ') : undefined;
}

/**
 * What the person calls rows a write names by id alone, as the device holds
 * them when it is made: a row can be gone by the time the change is refused.
 * Rows of a known type are read where they are stored; any other is found by
 * its id in a copy of the whole store, as ids are unique cuids.
 */
export function nameOfRows(
  cache: ApolloCache,
  ids: readonly string[],
  type: string | null,
): string | undefined {
  if (ids.length === 0) return undefined;
  // Rows the replica holds are read there; Apollo's cache holds the rest.
  const writes = heldReplicaWrites();
  const fromCache = type
    ? ids.map(id => storedRow(cache, type, id))
    : scannedRows(cache, ids);
  const rows = ids.map((id, at) => writes?.heldRow(id, type) ?? fromCache[at]);
  const names = rows.flatMap(row => nameIn(row) ?? []);
  return names.length > 0 ? names.join(', ') : undefined;
}

/**
 * What a queued write is told apart by, from what it changes as the device
 * holds that now: as it is made, and again for the part of a batch left of it.
 */
export function nameOfEntry(
  cache: ApolloCache,
  entry: Omit<QueuedMutation, 'name'>,
): string | undefined {
  return (
    nameOfChange(entry) ??
    nameOfRows(cache, queuedSubject(entry).subjectIds, subjectTypeOf(entry)) ??
    // A batch has no name of its own: its stack's says what it is.
    (entry.orderedBy
      ? nameIn(heldReplicaWrites()?.heldRow(entry.orderedBy, null))
      : undefined)
  );
}

/** A row's name fields; a type has only one of them. */
const storedRow = (cache: ApolloCache, type: string, id: string): unknown => {
  const cacheId = cache.identify({ __typename: type, id });
  if (!cacheId) return undefined;
  return cache.readFragment({
    id: cacheId,
    fragment: fieldsFragment(type, 'itemName name'),
    returnPartialData: true,
  });
};

const scannedRows = (cache: ApolloCache, ids: readonly string[]): unknown[] => {
  const store: unknown = cache.extract();
  if (!isRecord(store)) return [];
  const keys = Object.keys(store);
  return ids.map(id => {
    const key = keys.find(entry => entry.endsWith(`:${id}`));
    return key ? store[key] : undefined;
  });
};
