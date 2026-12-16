import { useEffect, useEffectEvent, useState } from 'react';
import type { ScrollViewProps } from 'react-native';
import { createValueContext } from '#hooks/utils/createValueContext';
import type { SlideDirection } from './types';
import type { useRowReflow } from './useRowReflow';

/**
 * What the rows of a `useRowPresence` list read while they change. It changes
 * only while a tapped row leaves, so the rows keep their own objects: FlashList
 * re-renders a cell whose `item` changes identity.
 */
export interface RowPresence {
  /** Tapped rows still sliding out, and the way each goes. */
  sliding: ReadonlyMap<string, SlideDirection>;
  /** Rows gone from the data, drawn until the drop. */
  gone: ReadonlyMap<string, unknown>;
  arrived: ReadonlySet<string>;
  reflowing: boolean;
  /** A row's slide out has ended. */
  onLeft: (key: string) => void;
}

export const RowPresenceContext = createValueContext<RowPresence>(
  'RowPresenceProvider',
);

/** One row's part in a change. */
export function rowPresenceOf(presence: RowPresence, key: string) {
  const tappedWay = presence.sliding.get(key);
  const [batch = 1] = presence.sliding.values();
  return {
    /** Tapped away, or gone from the data: it slides out and its press does nothing. */
    leaving: tappedWay !== undefined || presence.gone.has(key),
    /** Its tap's way, or the tapped row's it leaves with. */
    direction: tappedWay ?? batch,
    /** Arrived with the last drop: drawn clear until the rows have moved. */
    hidden: presence.reflowing && presence.arrived.has(key),
  };
}

interface Presence<T> {
  /** The rows last reconciled, and their keys joined. */
  rows: readonly T[];
  signature: string;
  /** The keys drawn, in order: the rows', and those gone but not yet dropped. */
  order: readonly string[];
  /** What each key drawn but gone from `rows` last held. */
  gone: ReadonlyMap<string, T>;
  /** Tapped rows still sliding out, and the way each goes. */
  sliding: ReadonlyMap<string, SlideDirection>;
  /** Whether a tapped row is out and waits on the drop, the only one that glides. */
  tapped: boolean;
  arrived: ReadonlySet<string>;
}

const sign = (keys: readonly string[]) => keys.join('\u0000');

const NONE: ReadonlySet<string> = new Set();
const NONE_SLIDING: ReadonlyMap<string, SlideDirection> = new Map();
const NONE_GONE: ReadonlyMap<string, never> = new Map<string, never>();

function initial<T>(
  rows: readonly T[],
  keyOf: (row: T) => string,
): Presence<T> {
  const order = rows.map(keyOf);
  return {
    rows,
    signature: sign(order),
    order,
    gone: NONE_GONE,
    sliding: NONE_SLIDING,
    tapped: false,
    arrived: NONE,
  };
}

/**
 * The drawn order once the rows land. Nothing lands while a row slides, so the
 * rows hold still under a finger still tapping, and one drop lands every
 * change: a drop that took the leavers before their arrivals would move the
 * rows below twice.
 */
function landed<T>(presence: Presence<T>, keyOf: (row: T) => string) {
  if (presence.sliding.size > 0) return presence;
  const drawn = new Set(presence.order);
  const order = presence.rows.map(keyOf);
  return { order, arrived: new Set(order.filter(key => !drawn.has(key))) };
}

function land<T>(
  presence: Presence<T>,
  keyOf: (row: T) => string,
): Presence<T> {
  if (presence.sliding.size > 0) return presence;
  const { order, arrived } = landed(presence, keyOf);
  const drawn = new Set(order);
  return {
    ...presence,
    order,
    arrived,
    tapped: false,
    gone: new Map([...presence.gone].filter(([key]) => drawn.has(key))),
  };
}

function reconcile<T>(
  presence: Presence<T>,
  rows: readonly T[],
  signature: string,
  keyOf: (row: T) => string,
): Presence<T> {
  // Rows that arrive in an empty list are its first, and a change no tap is
  // waiting on (a sort, a filter, a sync) is the list as it now is: drawn at
  // once, as FlashList draws a new `data`.
  if (presence.order.length === 0 || !presence.tapped) {
    return initial(rows, keyOf);
  }
  const keys = new Set(rows.map(keyOf));
  const gone = new Map(presence.gone);
  for (const row of presence.rows) {
    const key = keyOf(row);
    if (!keys.has(key)) gone.set(key, row);
  }
  for (const key of gone.keys()) if (keys.has(key)) gone.delete(key);
  return { ...presence, rows, signature, gone };
}

const without = <V>(map: ReadonlyMap<string, V>, key: string) =>
  new Map([...map].filter(([each]) => each !== key));

/**
 * The rows a list draws while they change, for `useRowReflow`'s list; each is
 * a `PresenceRow` under `RowPresenceContext`. The data changes at the tap; a
 * tapped row (`slideOut`) stays in its place until its slide ends. Once no row
 * slides, one drop takes every row that left as the rest glide into place, and
 * the rows that arrived fade in after them. A change no tap waits on lands at
 * once. `keyOf` is read in state updates, so it is a module-scope function.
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

  // Once no tapped row slides, one drop lands every change, gliding the rows
  // into place; a tapped row the data still holds lands where it is.
  const drawnSignature = sign(current.order);
  const settled = current.tapped && current.sliding.size === 0;
  const moves = sign(landed(current, keyOf).order) !== drawnSignature;
  const drop = useEffectEvent(() => {
    const landAll = () => setPresence(state => land(state, keyOf));
    if (moves) reflow.removeRow(landAll);
    else landAll();
  });
  useEffect(() => {
    if (settled) drop();
  }, [settled, drawnSignature]);

  const byKey = new Map(rows.map(row => [keyOf(row), row]));
  const drawn = current.order.flatMap(key => {
    const row = byKey.get(key) ?? current.gone.get(key);
    return row === undefined ? [] : [row];
  });

  const slideOut = (key: string, direction: SlideDirection = 1) =>
    setPresence(state =>
      state.order.includes(key)
        ? {
            ...state,
            tapped: true,
            sliding: new Map([...state.sliding, [key, direction]]),
          }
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
    setPresence(state => land({ ...state, sliding: NONE_SLIDING }, keyOf));
    reflow.onScrollBeginDrag(event);
  };

  const presenceValue: RowPresence = {
    sliding: current.sliding,
    gone: current.gone,
    arrived: current.arrived,
    reflowing: reflow.reflowing,
    onLeft,
  };

  return {
    rows: drawn,
    presence: presenceValue,
    slideOut,
    onScrollBeginDrag: handleScrollBeginDrag,
  };
}
