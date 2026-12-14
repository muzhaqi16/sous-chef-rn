type Named = { readonly id: string } | null | undefined;

/** The entry `ref` names, or null for none or one the device does not hold. */
export const heldEntry = <T>(
  index: ReadonlyMap<string, T>,
  ref: Named,
): T | null => (ref ? index.get(ref.id) ?? null : null);
