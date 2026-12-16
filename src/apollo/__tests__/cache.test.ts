import { InMemoryCache, type TypedDocumentNode } from '@apollo/client';
import { parse } from 'graphql';
import { makeCache } from '../cache';
import { typedConnectionOf } from '#/test-utils/fixtures/connectionOf';
import { seedFragment, seedQuery } from '#/test-utils/apolloMockProvider';

interface Page {
  after?: string;
  hasNextPage?: boolean;
  endCursor?: string | null;
  totalCount?: number | null;
}

interface ConnectionRead {
  edges: { node: { id: string } }[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

/** The entity `p1` as a list's fragment selects it: its key, and the list. */
interface ListHolder {
  __typename: string;
  id: string;
  [field: string]: ConnectionRead | string;
}

const CONNECTION =
  'totalCount edges { node { id } } pageInfo { hasNextPage endCursor }';

/** One page of `type` rows; a `null` count is one the server did not state. */
const pageOf = (
  type: string,
  ids: string[],
  { totalCount = ids.length, ...page }: Omit<Page, 'after'> = {},
) => ({
  ...typedConnectionOf(
    type,
    ids.map(id => ({ __typename: type, id })),
    page,
  ),
  totalCount,
});

const idsOf = (connection: ConnectionRead | undefined) =>
  connection?.edges.map(edge => edge.node.id);

/** `<parent>(id).<field>(after:)` as a screen pages it, on a fresh cache. */
describe('makeCache', () => {
  it('returns an InMemoryCache', () => {
    expect(makeCache()).toBeInstanceOf(InMemoryCache);
  });
});

describe('a null answer keeps what the cache holds', () => {
  const listWith = (suggestions: object | null) => ({
    shoppingList: { __typename: 'ShoppingList', id: 'list-1', suggestions },
  });

  it.each([
    [
      'ShoppingList.suggestions',
      parse(
        'query Suggestions($id: ID!) { shoppingList(id: $id) { id suggestions { popular { id name } } } }',
      ),
      { id: 'list-1' },
      listWith({
        __typename: 'ShoppingListSuggestions',
        popular: [
          { __typename: 'ShoppingListSuggestion', id: 'sug-1', name: 'Butter' },
        ],
      }),
      listWith(null),
    ],
  ])('%s', (_field, query, variables, held, answer) => {
    const cache = makeCache();
    seedQuery(cache, { query, variables, data: held });
    seedQuery(cache, { query, variables, data: answer });

    expect(cache.readQuery({ query, variables })).toEqual(held);
  });
});

describe('ShoppingList.suggestions', () => {
  const query = parse(
    'query Suggestions($id: ID!) { shoppingList(id: $id) { id suggestions { popular { id name } } } }',
  );
  const variables = { id: 'list-1' };
  const suggesting = (name: string) => ({
    shoppingList: {
      __typename: 'ShoppingList',
      id: 'list-1',
      suggestions: {
        __typename: 'ShoppingListSuggestions',
        popular: [{ __typename: 'ShoppingListSuggestion', id: name, name }],
      },
    },
  });

  it('reads the latest answer that holds suggestions', () => {
    const cache = makeCache();
    seedQuery(cache, { query, variables, data: suggesting('Butter') });
    seedQuery(cache, { query, variables, data: suggesting('Oat milk') });

    expect(cache.readQuery({ query, variables })).toEqual(
      suggesting('Oat milk'),
    );
  });
});

/** A list selected bare, and with `args` as a screen reads it, on entity `p1`. */
const oneListOf = (
  typename: string,
  field: string,
  nodeType: string,
  args: string,
) => {
  const selecting = (selected: string): TypedDocumentNode<ListHolder> =>
    parse(
      `fragment List on ${typename} { id ${field}${selected} { ${CONNECTION} } }`,
    );
  const paged = selecting(args);
  const bare = selecting('');
  const write = (
    cache: InMemoryCache,
    fragment: TypedDocumentNode<ListHolder>,
    ids: string[],
    { after, ...page }: Page = {},
  ) =>
    seedFragment(cache, {
      fragment,
      variables: { first: 2, after },
      data: {
        __typename: typename,
        id: 'p1',
        [field]: pageOf(nodeType, ids, page),
      },
    });
  const read = (
    cache: InMemoryCache,
    fragment: TypedDocumentNode<ListHolder>,
  ) => {
    const list = cache.readFragment({
      id: `${typename}:p1`,
      fragment,
      variables: { first: 2 },
    })?.[field];
    return typeof list === 'string' ? undefined : list;
  };
  return { paged, bare, write, read };
};

// A screen reads the list with arguments; a derived or local write names none.
describe('Recipe.ingredientsConnection is one list whatever arguments read it', () => {
  const { paged, bare, write, read } = oneListOf(
    'Recipe',
    'ingredientsConnection',
    'RecipeIngredient',
    '(first: $first)',
  );

  it('reads a list written with no arguments through a selection that carries them', () => {
    const cache = makeCache();
    write(cache, bare, ['n-local']);

    expect(idsOf(read(cache, paged))).toEqual(['n-local']);
  });
});

describe('entity merges', () => {
  /** Writes each `[selection, fields]` to one entity in turn, then reads every selection back. */
  const afterWrites = (typename: string, writes: [string, object][]) => {
    const cache = makeCache();
    const fragmentOf = (selection: string) =>
      parse(`fragment Fields on ${typename} { id ${selection} }`);
    for (const [selection, fields] of writes) {
      seedFragment(cache, {
        fragment: fragmentOf(selection),
        data: { __typename: typename, id: 'e1', ...fields },
      });
    }
    return cache.readFragment({
      id: `${typename}:e1`,
      fragment: fragmentOf(writes.map(([selection]) => selection).join(' ')),
    });
  };
  const imageUrl = 'https://example.com/banana.jpg';
  const media = {
    nutritions: { calories: 100 },
    images: [{ __typename: 'ItemImage', url: 'test.jpg', kind: 'MAIN' }],
    imageUrl,
  };

  it.each<[string, string, [string, object][], object]>([
    [
      'Item keeps the media and nutrition a write omits',
      'Item',
      [
        ['nutritions images { url kind } imageUrl', media],
        ['name', { name: 'Renamed' }],
      ],
      { name: 'Renamed', ...media },
    ],
    [
      'Item.imageUrl clears on an explicit null',
      'Item',
      [
        ['imageUrl', { imageUrl }],
        ['imageUrl', { imageUrl: null }],
      ],
      { imageUrl: null },
    ],
    [
      'ShoppingListItem merges a partial write field-wise',
      'ShoppingListItem',
      [
        ['notes', { notes: 'Oat' }],
        ['version', { version: 2 }],
      ],
      { notes: 'Oat', version: 2 },
    ],
    [
      'UserProfile merges two partial selections field-wise',
      'User',
      [
        [
          'profile { id firstName lastName }',
          {
            profile: {
              __typename: 'UserProfile',
              id: 'up-1',
              firstName: 'John',
              lastName: 'Doe',
            },
          },
        ],
        [
          'profile { id avatar }',
          {
            profile: {
              __typename: 'UserProfile',
              id: 'up-1',
              avatar: 'avatar.png',
            },
          },
        ],
      ],
      { profile: { firstName: 'John', lastName: 'Doe', avatar: 'avatar.png' } },
    ],
  ])('%s', (_name, typename, writes, expected) => {
    expect(afterWrites(typename, writes)).toMatchObject(expected);
  });
});

describe.each([
  ['pantryItem', 'PantryItem'],
  ['pantry', 'Pantry'],
  ['recipe', 'Recipe'],
  ['home', 'Home'],
])('by-id root field Query.%s', (field, typename) => {
  const query = parse(`query ById($id: ID!) { ${field}(id: $id) { id } }`);
  const variables = { id: 'e1' };
  const read = (cache: InMemoryCache) => cache.readQuery({ query, variables });
  const answerNull = (cache: InMemoryCache) =>
    seedQuery(cache, { query, variables, data: { [field]: null } });
  const writeRow = (cache: InMemoryCache, version: number) =>
    seedFragment(cache, {
      fragment: parse(`fragment Row on ${typename} { id version }`),
      data: { __typename: typename, id: 'e1', version },
    });

  it(`reads null over the ${typename} the device still holds, until another version is written`, () => {
    const cache = makeCache();
    writeRow(cache, 2);
    // Deleted elsewhere: the device missed the removal.
    answerNull(cache);
    expect(read(cache)).toEqual({ [field]: null });

    // As the persisted cache restores it.
    const restored = makeCache();
    restored.restore(cache.extract());
    expect(read(restored)).toEqual({ [field]: null });

    // A list page still carrying the stale copy brings nothing back.
    writeRow(cache, 2);
    expect(read(cache)).toEqual({ [field]: null });

    writeRow(cache, 3);
    expect(read(cache)).toMatchObject({ [field]: { id: 'e1' } });
  });

  // A move answers `shoppingListItem: null` for the line it takes off the
  // list, and an add that reuses that line writes it back under the same id.
  it(`reads a ${typename} written back after the server answered null`, () => {
    const cache = makeCache();
    answerNull(cache);
    expect(read(cache)).toEqual({ [field]: null });

    writeRow(cache, 1);
    expect(read(cache)).toMatchObject({ [field]: { id: 'e1' } });
  });
});
