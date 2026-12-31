import type { ApolloClient } from '@apollo/client';
import { eq } from 'drizzle-orm';
import { rawQuery } from '#apollo/feed/rowFeedParts';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import { holdsKind, type TableNames } from '#replica/localReplica';
import { rowDb } from '#replica/rowDb';
import { REACH_TABLE, type RowStore } from '#replica/rowStore';
import { useRowRead, useTableRead } from '#replica/useLiveRows';
import { logger } from '#utils/environment';
import { isRecord } from '#utils/isRecord';
import {
  AccountRowDocument,
  type Account_RowFragment,
} from './account.generated';
import {
  ACCOUNT_TABLE,
  accountRows,
  type AccountRow,
} from './accountRows.generated';

const readAccount = (store: RowStore, id: string): AccountRow | null =>
  rowDb(store).select().from(accountRows).where(eq(accountRows.id, id)).get() ??
  null;

/** The signed-in account's row, or null before the device holds it. */
export const useAccountRow = (userId: string | null): AccountRow | null =>
  useRowRead(
    heldReplica(),
    ACCOUNT_TABLE.name,
    userId,
    'account',
    readAccount,
    null,
  );

const ACCOUNT_KIND: string = SyncScopeKind.User;

/**
 * True once the device holds all of the account's rows in `tables`; the row a
 * sign-in lands is not the whole account. Its feed's read lands the account's
 * own row, so that is watched: with no other row, nothing else moves.
 */
export const useAccountHeld = (tables: TableNames): boolean =>
  useTableRead(
    heldReplica(),
    [ACCOUNT_TABLE.name, REACH_TABLE],
    `account-held:${tables.join('+')}`,
    open => holdsKind(open, ACCOUNT_KIND, tables),
    false,
  );

/** The account's row as the replica holds it now, outside React. */
export const heldAccountRow = (userId: string): AccountRow | null => {
  const store = heldReplica();
  return store ? readAccount(store, userId) : null;
};

/**
 * An answer stating the account's row lands as the server's: a sign-in's, so
 * its settings read from the session's first frame, and a plain send's.
 */
export function landAccountAnswer(account: Account_RowFragment): void {
  heldReplicaWrites()?.applyServer({
    rows: [{ table: ACCOUNT_TABLE.name, row: account }],
  });
}

/**
 * Lands the account's row a raw answer (`rawQuery`) states as the server's.
 * Its id, or null when the answer states none.
 */
export function landRawAccountRow(account: unknown): string | null {
  if (!isRecord(account) || typeof account.id !== 'string') return null;
  heldReplicaWrites()?.applyServer({
    rows: [{ table: ACCOUNT_TABLE.name, row: { ...account, id: account.id } }],
  });
  return account.id;
}

/**
 * Asks the server for the account's row and lands it over the held one, which
 * stays readable until then: for what the feed carries no change to. Null when
 * the read failed.
 */
export async function rereadAccountRow(
  client: ApolloClient,
): Promise<AccountRow | null> {
  const { data, error } = await rawQuery(client, AccountRowDocument, {});
  const id = landRawAccountRow(data?.me);
  if (!id) {
    logger.warn('Account re-read failed:', error);
    return null;
  }
  return heldAccountRow(id);
}
