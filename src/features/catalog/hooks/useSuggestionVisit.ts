import { useState } from 'react';

/**
 * Where a suggestion the sheet acted on stands: its write on its way, settled
 * without a refusal, or settled with a fetch of the suggestions asked since.
 */
type Taken = 'pending' | 'settled' | 'asked';

const NONE: ReadonlyMap<string, Taken> = new Map();

const moved = (
  taken: ReadonlyMap<string, Taken>,
  from: Taken,
  to: Taken | null,
): ReadonlyMap<string, Taken> => {
  const next = new Map<string, Taken>();
  taken.forEach((stands, itemId) => {
    if (stands !== from) next.set(itemId, stands);
    else if (to) next.set(itemId, to);
  });
  return next;
};

/**
 * The suggestions this sheet added or restocked, left out until the server's
 * answer states the write: a fetch asked after the write settled stands as the
 * server returns it, and a refused write puts its suggestion back at once.
 */
export function useSuggestionVisit(fetching: boolean) {
  const [taken, setTaken] = useState(NONE);
  const [wasFetching, setWasFetching] = useState(fetching);
  if (fetching !== wasFetching) {
    setWasFetching(fetching);
    setTaken(
      fetching ? moved(taken, 'settled', 'asked') : moved(taken, 'asked', null),
    );
  }

  return {
    actedOn: new Set(taken.keys()),
    takeOut: (itemId: string) =>
      setTaken(current => new Map(current).set(itemId, 'pending')),
    putBack: (itemId: string) =>
      setTaken(current => {
        const next = new Map(current);
        next.delete(itemId);
        return next;
      }),
    settle: (itemId: string) =>
      setTaken(current =>
        current.get(itemId) === 'pending'
          ? new Map(current).set(itemId, 'settled')
          : current,
      ),
  };
}
