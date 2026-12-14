import { useEffect, useEffectEvent, useState } from 'react';
import type { ScrollViewProps } from 'react-native';
import type { useRowReflow } from './useRowReflow';

/** A row as its list draws it. */
export interface PresentRow<T> {
  key: string;
  row: T;
  /** Tapped away: it slides out in its place, and its press does nothing. */
  leaving: boolean;
  /** Arrived with the last drop: drawn clear until the rows have moved. */
  hidden: boolean;
}

interface Presence<T> {
  /** The rows last reconciled, and their keys joined. */
  rows: readonly T[];
  signature: string;
  /** The keys drawn, in order: the rows', and those gone but not yet dropped. */
  order: readonly string[];
  /** What each key drawn but gone from `rows` last held. */
  gone: ReadonlyMap<string, T>;
  sliding: ReadonlySet<string>;
  arrived: ReadonlySet<string>;
}

const sign = (keys: readonly string[]) => keys.join('\u0000');

const NONE: ReadonlySet<string> = new Set();

function initial<T>(
  rows: readonly T[],
  keyOf: (row: T) => string,
): Presence<T> {
  const order = rows.map(keyOf);
  return {
    rows,
    signature: sign(order),
    order,
    gone: new Map(),
    sliding: NONE,
    arrived: NONE,
  };
}

/** `next`, with each `keep` key of `prev` held among them where it stood. */
function merge(
  prev: readonly string[],
  next: readonly string[],
  keep: ReadonlySet<string>,
): string[] {
  const inNext = new Set(next);
  const kept = new Map<string, string[]>();
  let pending: string[] = [];
  for (const key of prev) {
    if (inNext.has(key)) {
      if (pending.length > 0) kept.set(key, pending);
      pending = [];
    } else if (keep.has(key)) {
      pending.push(key);
    }
  }
  return [...next.flatMap(key => [...(kept.get(key) ?? []), key]), ...pending];
}

/**
 * The drawn order once every row not sliding has landed. A row that arrives
 * while one slides waits for the next drop, so it fades in after the move.
 */
function landed<T>(presence: Presence<T>, keyOf: (row: T) => string) {
  const drawn = new Set(presence.order);
  const keys = presence.rows.map(keyOf);
  const next =
    presence.sliding.size > 0 ? keys.filter(key => drawn.has(key)) : keys;
  return {
    order: merge(presence.order, next, presence.sliding),
    arrived: new Set(next.filter(key => !drawn.has(key))),
  };
}

function land<T>(presence: Presence<T>, keyOf: (row: T) => string) {
  const { order, arrived } = landed(presence, keyOf);
  const drawn = new Set(order);
  return {
    ...presence,
    order,
    arrived,
    gone: new Map([...presence.gone].filter(([key]) => drawn.has(key))),
  };
}

function reconcile<T>(
  presence: Presence<T>,
  rows: readonly T[],
  signature: string,
  keyOf: (row: T) => string,
): Presence<T> {
  // Rows that arrive in an empty list are its first: drawn at once.
  if (presence.order.length === 0) return initial(rows, keyOf);
  const keys = new Set(rows.map(keyOf));
  const gone = new Map(presence.gone);
  for (const row of presence.rows) {
    const key = keyOf(row);
    if (!keys.has(key)) gone.set(key, row);
  }
  for (const key of gone.keys()) if (keys.has(key)) gone.delete(key);
  return { ...presence, rows, signature, gone };
}

const without = (set: ReadonlySet<string>, key: string) =>
  new Set([...set].filter(each => each !== key));

/**
 * The rows a list draws while they change, for `useRowReflow`'s list. The data
 * changes at the tap; the tapped row (`slideOut`) stays in its place until its
 * slide ends (`onLeft`), then one drop takes every row that left, the rows
 * below glide up, and a row that arrived meanwhile fades in after them.
 * `keyOf` is read in state updates, so it is a module-scope function.
 */
export function useRowPresence<T>(
  rows: readonly T[],
  keyOf: (row: T) => string,
  reflow: ReturnType<typeof useRowReflow>,
) {
  const [presence, setPresence] = useState(() => initial(rows, keyOf));
  const signature = sign(rows.map(keyOf));
  let current = presence;
  if (signature !== presence.signature) {
    current = reconcile(presence, rows, signature, keyOf);
    setPresence(current);
  }

  // One drop per drawn order: an armed drop lands whatever changed meanwhile.
  const drawnSignature = sign(current.order);
  const due = sign(landed(current, keyOf).order) !== drawnSignature;
  const drop = useEffectEvent(() =>
    reflow.removeRow(() => setPresence(state => land(state, keyOf))),
  );
  useEffect(() => {
    if (due) drop();
  }, [due, drawnSignature]);

  const byKey = new Map(rows.map(row => [keyOf(row), row]));
  const drawn = current.order.flatMap((key): PresentRow<T>[] => {
    const row = byKey.get(key) ?? current.gone.get(key);
    if (row === undefined) return [];
    return [
      {
        key,
        row,
        leaving: current.sliding.has(key),
        hidden: reflow.reflowing && current.arrived.has(key),
      },
    ];
  });

  const slideOut = (key: string) =>
    setPresence(state =>
      state.order.includes(key)
        ? { ...state, sliding: new Set([...state.sliding, key]) }
        : state,
    );

  const onLeft = (key: string) =>
    setPresence(state =>
      state.sliding.has(key)
        ? { ...state, sliding: without(state.sliding, key) }
        : state,
    );

  // A recycled cell drops its slide: while the list scrolls, every row that
  // left drops at once, without the glide `useRowReflow` turns off.
  const handleScrollBeginDrag: ScrollViewProps['onScrollBeginDrag'] = event => {
    setPresence(state => land({ ...state, sliding: NONE }, keyOf));
    reflow.onScrollBeginDrag(event);
  };

  return {
    rows: drawn,
    slideOut,
    onLeft,
    onScrollBeginDrag: handleScrollBeginDrag,
  };
}
