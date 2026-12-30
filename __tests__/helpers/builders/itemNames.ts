/**
 * A catalog item's names in languages other than its own, as the API answers
 * them to everyone, whatever language the app is in.
 */
import type { ListSavingsQuery } from '#features/shoppingList/hooks/useListSavings.generated';
import { typedConnectionOf } from '../fixtures/connectionOf';

type Candidate =
  ListSavingsQuery['shoppingListStoreSavings']['candidates'][number];
type NamesAnswer = NonNullable<
  Candidate['lines'][number]['product']
>['displayNamesConnection'];

/** An item's name by language; none unless said. */
export type ItemNames = Readonly<Record<string, string>>;

export const namesConnection = (names: ItemNames = {}): NamesAnswer =>
  typedConnectionOf(
    'ItemDisplayName',
    Object.entries(names).map(
      ([language, text]): NamesAnswer['edges'][number]['node'] => ({
        __typename: 'ItemDisplayName',
        language,
        text,
      }),
    ),
  );
