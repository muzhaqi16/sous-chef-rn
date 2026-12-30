/**
 * A catalog item's names in languages other than its own, as the API answers
 * them to everyone, whatever language the app is in.
 */
import type { ItemDisplayName } from '#graphql/generated/schemaTypes';

/** An item's name by language; none unless said. */
export type ItemNames = Readonly<Record<string, string>>;

export const displayNames = (names: ItemNames = {}): ItemDisplayName[] =>
  Object.entries(names).map(([language, text]) => ({
    __typename: 'ItemDisplayName',
    language,
    text,
  }));
