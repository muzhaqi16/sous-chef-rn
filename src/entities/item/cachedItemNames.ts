import type { ApolloCache } from '@apollo/client';
import type { NamedItem } from '#domain/items/itemNames';
import {
  CachedItemNames_ItemFragmentDoc,
  CachedItemNames_ItemSuggestionFragmentDoc,
} from './cachedItemNames.generated';

/** An item's names as an earlier read answered them, else `name` alone. */
export const cachedItemNames = (
  cache: ApolloCache,
  { id, name }: { id: string; name: string },
): NamedItem =>
  cache.readFragment({
    from: { __typename: 'Item', id },
    fragment: CachedItemNames_ItemFragmentDoc,
    fragmentName: 'cachedItemNames_item',
  }) ??
  cache.readFragment({
    from: { __typename: 'ItemSuggestion', id },
    fragment: CachedItemNames_ItemSuggestionFragmentDoc,
    fragmentName: 'cachedItemNames_itemSuggestion',
  }) ?? { name, displayNames: [] };
