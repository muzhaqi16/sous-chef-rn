import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { displayNames, type ItemNames } from '#/test-utils/builders/itemNames';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { inLanguage } from '#/test-utils/inLanguage';
import { useStore } from '#store';
import { GetShoppingListSuggestionsDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { useSuggestionDismissal } from '#features/catalog/hooks/useSuggestionDismissal';
import { SuggestionSurface } from '#graphql/generated/schemaTypes';
import { useShoppingListSuggestions } from '../useShoppingListSuggestions';

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({ isOnline: true, apiReachable: true });
});

type Section = 'recentlyDeleted' | 'frequentlyAdded' | 'popular';

/** A suggestion the server makes for `item-<id>`, in its section. */
interface SuggestionSeed {
  id: string;
  section: Section;
  names?: ItemNames;
}

const suggestionRow = ({ id, section, names }: SuggestionSeed) => ({
  id,
  itemId: `item-${id}`,
  name: `Item ${id}`,
  // A removed line is read under its own name alone.
  ...(section !== 'recentlyDeleted' && { displayNames: displayNames(names) }),
  category: null,
  imageUrl: null,
  defaultUnitId: null,
});

/** The server's suggestions for list-1, each in its section. */
const suggestionsFor = (suggestions: readonly SuggestionSeed[]) => {
  const inSection = (section: Section) =>
    suggestions.filter(s => s.section === section).map(suggestionRow);
  return {
    shoppingList: {
      id: 'list-1',
      version: 1,
      suggestions: {
        recentlyDeleted: inSection('recentlyDeleted'),
        frequentlyAdded: inSection('frequentlyAdded'),
        popular: inSection('popular'),
      },
    },
  };
};

const suggesting = (suggestions: readonly SuggestionSeed[]) =>
  new EdgeServer().answers(
    GetShoppingListSuggestionsDocument,
    suggestionsFor(suggestions),
  );

/** The suggestions for `listId` on a device holding list-1, read through `server`. */
const suggestionsOn = (server: EdgeServer, listId: string | null = 'list-1') =>
  renderHookOnDevice(
    () => useShoppingListSuggestions({ shoppingListId: listId ?? undefined }),
    {
      seed: [
        anAccount({ id: 'user-1' }),
        aShoppingList({ id: 'list-1', version: 1 }),
      ],
      link: server.link,
    },
  ).result;

/** The suggestions for list-1, once `server` has answered the read. */
const answeredOn = async (server: EdgeServer) => {
  const suggestions = suggestionsOn(server);
  await server.answered(GetShoppingListSuggestionsDocument);
  return suggestions;
};

describe('useShoppingListSuggestions', () => {
  it('is loading before the network resolves', () => {
    const suggestions = suggestionsOn(new EdgeServer());

    expect(suggestions.current.state).toBe('loading');
  });

  it('is empty when the server has no suggestions', async () => {
    const suggestions = await answeredOn(suggesting([]));

    expect(suggestions.current.state).toBe('empty');
    expect(suggestions.current.grouped.recentlyDeleted).toEqual([]);
    expect(suggestions.current.grouped.frequentlyAdded).toEqual([]);
    expect(suggestions.current.grouped.popular).toEqual([]);
  });

  it('groups suggestions by source', async () => {
    const suggestions = await answeredOn(
      suggesting([
        { id: '1', section: 'recentlyDeleted' },
        { id: '2', section: 'recentlyDeleted' },
        { id: '3', section: 'frequentlyAdded' },
        { id: '4', section: 'popular' },
      ]),
    );

    expect(suggestions.current.state).toBe('ready');
    expect(suggestions.current.grouped.recentlyDeleted).toHaveLength(2);
    expect(suggestions.current.grouped.frequentlyAdded).toHaveLength(1);
    expect(suggestions.current.grouped.popular).toHaveLength(1);
  });

  it("names a catalog food in the app's language, and a removed line as it was", async () => {
    const suggestions = await answeredOn(
      suggesting([
        { id: '1', section: 'recentlyDeleted' },
        { id: '2', section: 'frequentlyAdded', names: { es: 'Leche' } },
        { id: '3', section: 'popular', names: { es: 'Huevos' } },
      ]),
    );

    await inLanguage('es', () => {
      const { recentlyDeleted, frequentlyAdded, popular } =
        suggestions.current.grouped;
      expect(
        [recentlyDeleted, frequentlyAdded, popular].map(
          rows => rows?.[0]?.name,
        ),
      ).toEqual(['Item 1', 'Leche', 'Huevos']);
    });
  });

  it('is an error, not empty, when the read fails online', async () => {
    const suggestions = await answeredOn(
      new EdgeServer().fails(
        GetShoppingListSuggestionsDocument,
        new Error('Network error'),
      ),
    );

    expect(suggestions.current.state).toBe('error');
  });

  it('is offline, not empty, when the server is unreachable and nothing was cached', async () => {
    useStore.setState({ isOnline: false, apiReachable: null });
    const suggestions = await answeredOn(
      new EdgeServer().fails(
        GetShoppingListSuggestionsDocument,
        new Error('Network error'),
      ),
    );

    expect(suggestions.current.state).toBe('offline');
  });

  it('retries the read', async () => {
    const server = suggesting([{ id: '1', section: 'popular' }]).fails(
      GetShoppingListSuggestionsDocument,
      new Error('Network error'),
      { times: 1 },
    );
    const suggestions = await answeredOn(server);
    expect(suggestions.current.state).toBe('error');

    act(() => {
      suggestions.current.refetch();
    });

    await server.answered(GetShoppingListSuggestionsDocument, 2);
    expect(suggestions.current.state).toBe('ready');
  });

  it('does not read without a list id', () => {
    const server = suggesting([]);
    const suggestions = suggestionsOn(server, null);

    expect(suggestions.current.state).toBe('empty');
    expect(server.received).toEqual([]);
  });
});

describe('useShoppingListSuggestions over held dismissals', () => {
  /** The list's suggestions, beside a dismissal from `surface`, once read. */
  const render = async (surface: SuggestionSurface) => {
    const server = suggesting([
      { id: 'a', section: 'frequentlyAdded' },
      { id: 'b', section: 'popular' },
      { id: 'c', section: 'popular' },
    ]);
    const { result } = renderHookOnDevice(
      () => ({
        suggestions: useShoppingListSuggestions({ shoppingListId: 'list-1' }),
        dismissal: useSuggestionDismissal(surface),
      }),
      {
        seed: [
          anAccount({ id: 'user-1' }),
          aShoppingList({ id: 'list-1', version: 1 }),
        ],
        link: server.link,
      },
    );
    await server.answered(GetShoppingListSuggestionsDocument);
    return result;
  };

  type View = Awaited<ReturnType<typeof render>>;

  const shown = (view: View) => {
    const {
      recentlyDeleted = [],
      frequentlyAdded = [],
      popular = [],
    } = view.current.suggestions.grouped;
    return [...recentlyDeleted, ...frequentlyAdded, ...popular].map(
      ({ itemId }) => itemId,
    );
  };

  const dismiss = (view: View, itemId: string) =>
    act(() => {
      view.current.dismissal.dismissSuggestion({ itemId, name: itemId });
    });

  it('leaves out a dismissed suggestion, and moves nothing else', async () => {
    const view = await render(SuggestionSurface.Shopping);
    expect(shown(view)).toEqual(['item-a', 'item-b', 'item-c']);

    dismiss(view, 'item-b');

    expect(shown(view)).toEqual(['item-a', 'item-c']);
  });

  it('keeps a suggestion dismissed only from the pantry', async () => {
    const view = await render(SuggestionSurface.Pantry);

    dismiss(view, 'item-b');

    expect(shown(view)).toEqual(['item-a', 'item-b', 'item-c']);
  });
});
