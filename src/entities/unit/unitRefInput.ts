import type { UnitRefInput } from '#graphql/generated/schemaTypes';

/** A unit as the device holds it: `id` is '' for one made here that the server has not named yet. */
export interface HeldUnitRef {
  readonly id: string;
  readonly symbol?: string | null;
}

/**
 * The unit a write states for a held unit: its id, else its symbol. Null when
 * the device knows neither, which the write's caller refuses to send.
 */
export function unitRefInputOf({
  id,
  symbol,
}: HeldUnitRef): UnitRefInput | null {
  if (id !== '') return { id };
  return symbol ? { symbol } : null;
}
