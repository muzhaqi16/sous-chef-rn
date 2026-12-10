import { SyncPageStatus } from '#graphql/generated/schemaTypes';
import type { FeedAnswer } from './types';

/** One scope's part of a page: its rows on it, and its cursor on the page that completes it. */
interface ScopePart<Row> {
  id: string;
  status: SyncPageStatus;
  cursor: string | null;
  hasMore: boolean;
  rows: readonly Row[];
}

/** One page of a batch, each scope whole before the next. */
export interface SnapshotsPage<Row> {
  endCursor: string | null;
  hasMore: boolean;
  scopes: readonly ScopePart<Row>[];
}

/** A scope read in full: its status, the cursor taken before its rows, and every row. */
export interface WholeScope<Row> {
  id: string;
  status: SyncPageStatus;
  cursor: string | null;
  rows: Row[];
}

/**
 * Reads a batch of scopes in full, one page after another. A scope is given
 * only once its rows end; one the server stops reaching gives none.
 */
export async function readWholeScopes<Row>(
  readPage: (after: string | null) => Promise<FeedAnswer<SnapshotsPage<Row>>>,
): Promise<FeedAnswer<WholeScope<Row>[]>> {
  const reading = new Map<string, Row[]>();
  const read: WholeScope<Row>[] = [];
  let after: string | null = null;
  let hasMore = true;
  while (hasMore) {
    const { data, error } = await readPage(after);
    if (data === undefined) return { error };
    for (const {
      id,
      status,
      cursor,
      hasMore: continues,
      rows,
    } of data.scopes) {
      if (status !== SyncPageStatus.Current) {
        reading.delete(id);
        read.push({ id, status, cursor: null, rows: [] });
        continue;
      }
      const held = [...(reading.get(id) ?? []), ...rows];
      if (continues) {
        reading.set(id, held);
        continue;
      }
      reading.delete(id);
      read.push({ id, status, cursor, rows: held });
    }
    ({ hasMore } = data);
    after = data.endCursor;
    if (hasMore && !after) {
      return { error: new Error('Snapshot lost its place') };
    }
  }
  return { data: read };
}
