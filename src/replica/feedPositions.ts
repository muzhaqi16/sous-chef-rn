/** Where a scope stands against the server. Cursors compare only for equality. */
export interface FeedPosition {
  kind: string;
  cursor: string;
  /** When the scope was last read in full, which dates what the feed omits. */
  snapshotAt: number;
  /**
   * The language that read was asked in, which names its rows carry; null
   * when unknown. A pull leaves the rest in it.
   */
  language: string | null;
}

const positions = new Map<string, FeedPosition>();
const listeners = new Set<() => void>();

const announce = (): void => {
  listeners.forEach(listener => listener());
};

export const positionOf = (scopeId: string): FeedPosition | undefined =>
  positions.get(scopeId);

/** The scopes the feed has taken on. Only these can leave on its say-so. */
export const heldScopes = (): ReadonlyMap<string, FeedPosition> => positions;

export function holdPosition(scopeId: string, position: FeedPosition): void {
  const moved = positions.get(scopeId)?.cursor !== position.cursor;
  positions.set(scopeId, position);
  if (moved) announce();
}

export function forgetPosition(scopeId: string): void {
  if (positions.delete(scopeId)) announce();
}

/** Forgets every position but those of `keptKinds`. */
export function clearPositions(keptKinds: readonly string[] = []): void {
  const gone = [...positions].filter(
    ([, { kind }]) => !keptKinds.includes(kind),
  );
  if (gone.length === 0) return;
  for (const [scopeId] of gone) positions.delete(scopeId);
  announce();
}

/**
 * For `useSyncExternalStore`: told when a scope starts or stops being held,
 * and when its cursor moves.
 */
export function subscribeToPositions(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
