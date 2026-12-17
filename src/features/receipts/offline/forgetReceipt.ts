import type { ApolloCache } from '@apollo/client';
import { rootFieldOf } from '#apollo/utils/documentOperation';
import type { EntityKey } from '#apollo/utils/entityKey';
import { scheduleIdle } from '#utils/scheduleIdle';
import { ReceiptResolutionDocument } from '../hooks/useReceiptMatches.generated';
import { ReceiptParseDocument } from '../hooks/useServerReceiptParse.generated';

/**
 * Drops an ended receipt's parse and line lookups, which nothing else reads
 * and the persisted cache would carry until sign-out. On idle, so a screen
 * still watching them lets go first and asks for none again.
 */
export function forgetReceipt(
  cache: ApolloCache,
  parseId: string | undefined,
): void {
  scheduleIdle(() => {
    for (const read of [ReceiptResolutionDocument, ReceiptParseDocument]) {
      cache.evict({ id: 'ROOT_QUERY', fieldName: rootFieldOf(read) });
    }
    if (parseId) {
      cache.evict({
        id: cache.identify({
          __typename: 'ReceiptParse',
          id: parseId,
        } satisfies EntityKey),
      });
    }
    cache.gc();
  });
}
