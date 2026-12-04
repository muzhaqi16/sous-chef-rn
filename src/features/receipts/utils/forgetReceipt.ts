import type { ApolloCache } from '@apollo/client';
import { scheduleIdle } from '#utils/scheduleIdle';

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
    cache.evict({ id: 'ROOT_QUERY', fieldName: 'resolveReceiptLines' });
    cache.evict({ id: 'ROOT_QUERY', fieldName: 'receiptParse' });
    if (parseId) {
      cache.evict({
        id: cache.identify({ __typename: 'ReceiptParse', id: parseId }),
      });
    }
    cache.gc();
  });
}
