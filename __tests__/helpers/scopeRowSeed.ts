/**
 * Scope rows a seed lands in the replica, completed from the SDL as their
 * feed answers them. It loads in node, so a builder over it seeds a device
 * client with nothing React Native installed.
 */
import type { OperationVariables } from '@apollo/client';
import type { DocumentNode } from 'graphql';
import { HomeReplicaChangesDocument } from '#features/home/offline/homeReplica.generated';
import { PantryReplicaChangesDocument } from '#features/pantry/offline/pantryReplica.generated';
import { UserFeedChangesDocument } from '#features/profile/offline/userFeed.generated';
import { ListFeedChangesDocument } from '#features/shoppingList/offline/listFeed.generated';
import { ReferenceFeedChangesDocument } from '#features/catalog/offline/referenceFeed.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { isRecord } from '#utils/isRecord';
import {
  holdScopes,
  landSeededRows,
  type CompleteRow,
  type SeedScope,
} from './listRowSeed';
import { completeFromSchema } from './schemaCompletion';

/** `data` as the server would state it, completed from the SDL. */
export const completeSeed = (
  document: DocumentNode,
  variables: OperationVariables | undefined,
  data: unknown,
): unknown => completeFromSchema(document, variables ?? {}, data, false, false);

const FEED_OF: Record<SeedScope, DocumentNode> = {
  list: ListFeedChangesDocument,
  pantry: PantryReplicaChangesDocument,
  home: HomeReplicaChangesDocument,
  account: UserFeedChangesDocument,
  reference: ReferenceFeedChangesDocument,
};

/**
 * A scope row a seed lands in the row store, completed as one row of its
 * feed's page, so it holds every field the feed's selection, and so its
 * table, has.
 */
export const completeRow: CompleteRow = (scope, row) => {
  const answer = completeSeed(
    FEED_OF[scope],
    { input: { scopes: [] } },
    { syncChanges: [{ changed: [row] }] },
  );
  const [page]: unknown[] =
    isRecord(answer) && Array.isArray(answer.syncChanges)
      ? answer.syncChanges
      : [];
  const [completed]: unknown[] =
    isRecord(page) && Array.isArray(page.changed) ? page.changed : [];
  // A failed completion hands the seed back as it was: say so, never land it.
  if (!isRecord(completed) || completed === row) {
    throw new Error(
      `completeRow: the ${scope} feed does not complete a ${String(
        row.__typename,
      )} row`,
    );
  }
  return completed;
};

/**
 * Scope rows land in the open replica as the feed lands them: a new row is
 * completed for its feed's selection, a held one takes what `data` states.
 */
export function landListSeed(data: unknown): void {
  landSeededRows(data, completeRow);
}

/**
 * The signed-in account's row as its feed lands it, completed from the SDL, so
 * a seed states only what its test reads; `held` also marks the account read
 * whole, as its feed's first snapshot does. Its restrictions and brand lists
 * land the same way through {@link landListSeed}.
 */
export function seedAccount(
  user: Record<string, unknown> & { id: string },
  { held = true }: { held?: boolean } = {},
): void {
  landSeededRows({ __typename: 'User', ...user }, completeRow);
  if (held) holdScopes(SyncScopeKind.User, [user.id]);
}
