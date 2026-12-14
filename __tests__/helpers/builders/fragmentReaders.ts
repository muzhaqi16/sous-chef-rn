import type { ApolloClient } from '@apollo/client';
import { Observable } from 'rxjs';
import { withDeadline } from '../cacheWaits';

/**
 * A `useFragment` reader's watch. React reads a reader's snapshot
 * (`getCurrentResult`) as it renders and when a delivery reaches the reader,
 * which `useFragment` hands over on its own timer (`setTimeout(update)`), so a
 * reader whose watch holds a newer result than it last read has not shown it.
 */
interface Reader {
  /** The watch's result now, read without counting as the reader's read. */
  readonly latest: () => unknown;
  read: { readonly value: unknown } | null;
  subscriptions: number;
  readonly woken: Set<() => void>;
}

let readers = new Set<Reader>();
const tracked = new WeakSet<ApolloClient>();

beforeEach(() => {
  readers = new Set();
});

/** Tracks each `useFragment` reader `client` serves from now on. */
export function trackFragmentReaders(client: ApolloClient): void {
  if (tracked.has(client)) return;
  tracked.add(client);
  client.watchFragment = new Proxy(client.watchFragment, {
    apply: (watch, self, args) => readerOf(Reflect.apply(watch, self, args)),
  });
}

/** The readers subscribed now whose watch holds what they have not read. */
export function readersBehind(): Reader[] {
  return [...readers].filter(isBehind);
}

/** Resolves once `reader` has read what its watch holds, or unsubscribed. */
export function readerCaughtUp(reader: Reader): Promise<void> {
  return withDeadline(
    done => {
      const check = () => {
        if (!readers.has(reader) || !isBehind(reader)) done();
      };
      reader.woken.add(check);
      return () => reader.woken.delete(check);
    },
    () => 'A useFragment reader never read what its watch holds',
  );
}

const isBehind = (reader: Reader): boolean =>
  reader.read !== null && reader.latest() !== reader.read.value;

const wake = (reader: Reader) => {
  for (const check of [...reader.woken]) check();
};

/** The watch `useFragment` reads, recording its reads and subscriptions. */
function readerOf(watch: unknown): unknown {
  if (!(watch instanceof Observable) || !('getCurrentResult' in watch)) {
    return watch;
  }
  const { getCurrentResult } = watch;
  if (typeof getCurrentResult !== 'function') return watch;
  const reader: Reader = {
    latest: (): unknown => Reflect.apply(getCurrentResult, watch, []),
    read: null,
    subscriptions: 0,
    woken: new Set(),
  };
  const observed = new Observable<unknown>(subscriber => {
    reader.subscriptions += 1;
    readers.add(reader);
    const subscription = watch.subscribe(subscriber);
    return () => {
      subscription.unsubscribe();
      reader.subscriptions -= 1;
      if (reader.subscriptions > 0) return;
      readers.delete(reader);
      wake(reader);
    };
  });
  return Object.assign(observed, {
    getCurrentResult: (): unknown => {
      const value = reader.latest();
      reader.read = { value };
      wake(reader);
      return value;
    },
  });
}
