import type { ApolloCache } from '@apollo/client';
import type { Unmasked } from '@apollo/client/masking';
import { GetPantryItemBatchesDocument } from './batches.generated';
import { BatchStatus, ExpiryKind } from '#graphql/generated/schemaTypes';
import { isRecord } from '#utils/isRecord';
import type { WriteRestatedBatches_PageFragment } from './restatedStack.generated';

/**
 * A stack's batches as a write's payload restates them, over the detail's
 * GetPantryItemBatches page. A first page replaces the window it covers.
 */
export function writeRestatedBatches(
  cache: ApolloCache,
  pantryItemId: string,
  page: Unmasked<WriteRestatedBatches_PageFragment>,
): void {
  cache.writeQuery({
    query: GetPantryItemBatchesDocument,
    variables: { pantryItemId },
    data: { __typename: 'Query', pantryItemBatchesConnection: page },
  });
}

/** A typed date is stated (`LABEL`); no date has no kind. */
export const typedExpiryKind = (expiresOn: string | null): ExpiryKind | null =>
  expiresOn ? ExpiryKind.Label : null;

/**
 * A date edit as the server applies it: every active batch the detail holds
 * takes the stack's date, as typed. False when it holds none.
 */
export function dateActiveBatches(
  cache: ApolloCache,
  pantryItemId: string,
  expiresOn: string | null,
): boolean {
  const page = cache.readQuery({
    query: GetPantryItemBatchesDocument,
    variables: { pantryItemId },
    optimistic: true,
  });
  const active = (page?.pantryItemBatchesConnection.edges ?? []).filter(
    ({ node }) => node.status === BatchStatus.Active,
  );
  for (const { node } of active) {
    cache.modify({
      id: cache.identify(node),
      fields: {
        expiresOn: () => expiresOn,
        expiresAtIsManual: () => true,
        expiryKind: () => typedExpiryKind(expiresOn),
      },
    });
  }
  return active.length > 0;
}

type BatchDate = { expiresOn: string; expiryKind: ExpiryKind };

/**
 * A Still good as the server applies it: each active batch the detail holds
 * dated `today` or earlier takes the new date, an estimate of its kind. Each
 * batch's own step is the server's, so its answer is read again after.
 * Returns the soonest date the held active batches carry then, which the
 * stack's date follows (LABEL where kinds share it); null when none is dated.
 */
export function moveDueBatches(
  cache: ApolloCache,
  pantryItemId: string,
  today: string,
  move: BatchDate,
): BatchDate | null {
  const page = cache.readQuery({
    query: GetPantryItemBatchesDocument,
    variables: { pantryItemId },
    optimistic: true,
  });
  let earliest: BatchDate | null = null;
  for (const { node } of page?.pantryItemBatchesConnection.edges ?? []) {
    if (node.status !== BatchStatus.Active || !node.expiresOn) continue;
    const due = node.expiresOn <= today;
    if (due) {
      cache.modify({
        id: cache.identify(node),
        fields: {
          expiresOn: () => move.expiresOn,
          expiresAtIsManual: () => false,
          expiryKind: () => move.expiryKind,
        },
      });
    }
    const dated: BatchDate = due
      ? move
      : {
          expiresOn: node.expiresOn,
          expiryKind: node.expiryKind ?? ExpiryKind.Label,
        };
    if (!earliest || dated.expiresOn < earliest.expiresOn) {
      earliest = dated;
    } else if (
      dated.expiresOn === earliest.expiresOn &&
      dated.expiryKind !== earliest.expiryKind
    ) {
      earliest = {
        expiresOn: earliest.expiresOn,
        expiryKind: ExpiryKind.Label,
      };
    }
  }
  return earliest;
}

/** An answer's `batchesConnection`, which a commit reads as `unknown`. */
export const isBatchesPage = (
  page: unknown,
): page is Unmasked<WriteRestatedBatches_PageFragment> =>
  isRecord(page) && Array.isArray(page.edges);

/** A new batch is the server's to build, so the screen reads the page again. */
export function dropBatchesPage(
  cache: ApolloCache,
  pantryItemId: string,
): void {
  cache.evict({
    id: 'ROOT_QUERY',
    fieldName: 'pantryItemBatchesConnection',
    args: { pantryItemId },
  });
}
