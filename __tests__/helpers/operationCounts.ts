import { ApolloLink } from '@apollo/client';
import type { DocumentNode } from 'graphql';
import { Observable } from 'rxjs';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { withDeadline } from './cacheWaits';

type Stage = 'requested' | 'answered';

/**
 * A link that counts each operation's requests and the answers it hands the
 * client, and waits on a count, never a clock. A wait is a plain promise, so
 * it loads in node; `operationLog` adds the waits that run inside `act`. A
 * wait that is never met fails with a count.
 */
export function operationCounts() {
  const counts = new Map<string, number>();
  const waiters: Array<{ key: string; nth: number; resolve: () => void }> = [];

  const count = (stage: Stage, name: string) => {
    const key = `${stage}:${name}`;
    const seen = (counts.get(key) ?? 0) + 1;
    counts.set(key, seen);
    for (const waiter of waiters.filter(w => w.key === key && w.nth <= seen)) {
      waiters.splice(waiters.indexOf(waiter), 1);
      waiter.resolve();
    }
  };

  const until = (stage: Stage, document: DocumentNode, nth: number) => {
    const name = operationNameOf(document);
    const key = `${stage}:${name}`;
    if ((counts.get(key) ?? 0) >= nth) return Promise.resolve();
    return withDeadline(
      done => {
        const waiter = { key, nth, resolve: done };
        waiters.push(waiter);
        return () => {
          const at = waiters.indexOf(waiter);
          if (at >= 0) waiters.splice(at, 1);
        };
      },
      () => `${name} was ${stage} ${counts.get(key) ?? 0} time(s), not ${nth}`,
    );
  };

  const link = new ApolloLink(
    (operation, forward) =>
      new Observable(observer => {
        const name = operation.operationName ?? '';
        count('requested', name);
        const subscription = forward(operation).subscribe({
          next: value => {
            observer.next(value);
          },
          error: (error: unknown) => {
            observer.error(error);
            count('answered', name);
          },
          complete: () => {
            observer.complete();
            count('answered', name);
          },
        });
        return () => {
          subscription.unsubscribe();
        };
      }),
  );

  return {
    link,
    /** Resolves once the operation has been sent `nth` times. */
    requested: (document: DocumentNode, nth = 1) =>
      until('requested', document, nth),
    /** Resolves once the operation's `nth` answer has reached the client. */
    answered: (document: DocumentNode, nth = 1) =>
      until('answered', document, nth),
    /** How many times the operation has been sent so far. */
    sent: (document: DocumentNode) =>
      counts.get(`requested:${operationNameOf(document)}`) ?? 0,
    /** Counts what reached the server past `link` (over a socket). */
    note: count,
  };
}
