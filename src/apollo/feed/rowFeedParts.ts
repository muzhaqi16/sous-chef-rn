import {
  ApolloLink,
  CombinedGraphQLErrors,
  type ApolloClient,
  type DocumentNode,
  type OperationVariables,
} from '@apollo/client';
import { addTypenameToDocument } from '@apollo/client/utilities';
import { SyncPageStatus } from '#graphql/generated/schemaTypes';
import type { RowTable } from '#replica/rowTables';
import type { RowKey, ServerRow } from '#replica/rowWrites';
import { isRecord } from '#utils/isRecord';
import type { FeedApplied } from './types';

/**
 * A request through the client's link chain, unmasked and never cached: the
 * rows need every field the document selects, fragments' included, and land
 * in the replica, not in Apollo's cache.
 */
export function rawQuery(
  client: ApolloClient,
  query: DocumentNode,
  variables: OperationVariables,
): Promise<{ data?: Record<string, unknown>; error?: unknown }> {
  return new Promise(resolve => {
    let data: Record<string, unknown> | undefined;
    // Named by `__typename` throughout, as the client's own reads are.
    ApolloLink.execute(
      client.link,
      {
        query: addTypenameToDocument(query),
        variables,
      },
      { client },
    ).subscribe({
      next: result => {
        // As Apollo's own reads give it, so a refusal's code, disposition and
        // wait read the same.
        if (result.errors?.length) {
          resolve({ error: new CombinedGraphQLErrors(result) });
        } else if (isRecord(result.data)) data = result.data;
      },
      error: (error: unknown) => resolve({ error }),
      complete: () =>
        resolve(data ? { data } : { error: new Error('No data') }),
    });
  });
}

const STATUSES: ReadonlySet<string> = new Set(Object.values(SyncPageStatus));

export const isStatus = (value: unknown): value is SyncPageStatus =>
  typeof value === 'string' && STATUSES.has(value);

export const textOf = (value: unknown): string | null =>
  typeof value === 'string' ? value : null;

const tableNamesOf = (tables: readonly RowTable<unknown, unknown>[]) =>
  new Map(tables.map(table => [table.typename, table.name]));

/** The rows among a page's entries, each in its table by its `__typename`. */
export function feedRowsOf(
  tables: readonly RowTable<unknown, unknown>[],
  entries: unknown,
): ServerRow[] {
  if (!Array.isArray(entries)) return [];
  const tableOf = tableNamesOf(tables);
  return entries.flatMap((entry: unknown) => {
    if (!isRecord(entry)) return [];
    const table = tableOf.get(String(entry.__typename));
    const id = textOf(entry.id);
    return table && id ? [{ table, row: { ...entry, id } }] : [];
  });
}

/** The rows a page names removed, each in its table by its `entityType`. */
export function feedRemovalsOf(
  tables: readonly RowTable<unknown, unknown>[],
  entries: unknown,
): RowKey[] {
  if (!Array.isArray(entries)) return [];
  const tableOf = tableNamesOf(tables);
  return entries.flatMap((entry: unknown) => {
    if (!isRecord(entry)) return [];
    const table = tableOf.get(String(entry.entityType));
    const id = textOf(entry.id);
    return table && id ? [{ table, id }] : [];
  });
}

/** The writes of this person's a page says it applied. */
export function feedAppliedOf(entries: unknown): FeedApplied[] {
  if (!Array.isArray(entries)) return [];
  return entries.flatMap((entry: unknown) => {
    if (!isRecord(entry)) return [];
    const { operationId, entityType, entityId, version } = entry;
    return typeof operationId === 'string' &&
      typeof entityType === 'string' &&
      typeof entityId === 'string'
      ? [
          {
            operationId,
            entityType,
            entityId,
            version: typeof version === 'number' ? version : null,
          },
        ]
      : [];
  });
}
