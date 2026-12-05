import type { ApolloCache } from '@apollo/client';
import type { Query } from '#graphql/generated/schemaTypes';

/**
 * The root fields the server answers in the caller's unit system (see
 * `UnitSystem`): a picker withholds a weight or volume outside it.
 */
const IN_CALLERS_UNIT_SYSTEM = [
  'consumptionUnitsForPantryItem',
  'restockUnitsForPantryItem',
] satisfies ReadonlyArray<keyof Query>;

/**
 * Drops them once the caller's unit system may have changed — the setting, or
 * the device locale "Device default" reads — so each is asked again when next
 * read. Converted amounts stay: their screens re-query on mount, and dropping
 * one leaves a recipe unreadable offline.
 */
export function dropUnitSystemAnswers(cache: ApolloCache): void {
  for (const fieldName of IN_CALLERS_UNIT_SYSTEM) {
    cache.evict({ id: 'ROOT_QUERY', fieldName });
  }
  cache.gc();
}
