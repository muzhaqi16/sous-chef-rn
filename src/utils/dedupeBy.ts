/**
 * Dedupe by what `keyOf` answers, keeping the first occurrence and input
 * order; `max` caps the result.
 */
export function dedupeBy<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  max?: number,
): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    const key = keyOf(item);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
    if (max !== undefined && result.length >= max) break;
  }
  return result;
}
