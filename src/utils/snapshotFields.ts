/**
 * The pre-write values of the keys an update writes. A key the source does not
 * CARRY is OMITTED, so the revert leaves it alone; one carried AS null is
 * recorded. Absent from the read is not empty in the store.
 */
export function snapshotFields<TFields extends object>(
  // `object`, not `Record<string, unknown>`: an interface without an index
  // signature is not assignable to that, forcing a cast at every call site.
  source: object | null | undefined,
  updates: Partial<TFields>,
): Partial<TFields> {
  if (!source) return {};
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(updates)) {
    if (key in source) out[key] = Reflect.get(source, key);
  }
  return out as Partial<TFields>;
}
