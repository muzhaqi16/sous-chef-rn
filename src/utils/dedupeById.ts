import { dedupeBy } from './dedupeBy';

/** `dedupeBy` on each item's `id`. */
export const dedupeById = <T extends { id: string }>(
  items: readonly T[],
  max?: number,
): T[] => dedupeBy(items, item => item.id, max);
