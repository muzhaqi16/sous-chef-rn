import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import {
  aShoppingList,
  noShoppingLists,
} from '#/test-utils/builders/shoppingList';
import { ListStatus } from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { useShoppingListsLite } from '../useShoppingListsLite';

const weekly = aShoppingList({ id: 'sl-1', name: 'Weekly' });
const party = aShoppingList({ id: 'sl-2', name: 'Party' });

const renderLists = (seed: readonly Seed[] = [], skip = false) =>
  renderHookOnDevice(() => useShoppingListsLite({ skip }), { seed }).result;

describe('useShoppingListsLite', () => {
  it('lists the lists the device holds, but not one completed or archived', () => {
    const lists = renderLists([
      weekly,
      party,
      aShoppingList({ id: 'sl-3', name: 'Done', status: ListStatus.Completed }),
      aShoppingList({ id: 'sl-4', name: 'Kept', status: ListStatus.Archived }),
    ]);

    expect(lists.current.state).toBe('ready');
    expect(lists.current.lists.map(list => list.name).sort()).toEqual([
      'Party',
      'Weekly',
    ]);
  });

  // The list screen and every list picker open on the default list.
  it('puts the default list first, and says which it is', () => {
    const lists = renderLists([
      weekly,
      aShoppingList({ id: 'sl-2', name: 'Party', isDefault: true }),
    ]);

    expect(
      lists.current.lists.map(({ id, isDefault }) => [id, isDefault]),
    ).toEqual([
      ['sl-2', true],
      ['sl-1', false],
    ]);
  });

  // A list made on the phone holds its home's id alone.
  it('names the home a list is in as the home is named now', () => {
    const lists = renderLists([
      aHome({ id: 'home-1', name: 'Our place' }),
      aShoppingList({ id: 'sl-1', home: { id: 'home-1', name: '' } }),
      aShoppingList({ id: 'sl-2', home: { id: 'home-2', name: 'Theirs' } }),
    ]);

    expect(lists.current.lists.map(list => list.home?.name).sort()).toEqual([
      'Our place',
      'Theirs',
    ]);
  });

  const ME = 'user-1';
  const ANA = { id: 'user-2', name: 'Ana' };
  const SHARED = { id: 'sl-1', name: 'Weekly', owner: ANA };
  const AT_HOME = { ...SHARED, home: { id: 'home-1', name: 'Home' } };

  it.each([
    ['their own', { ...SHARED, owner: { id: ME, name: 'Sam' } }, 'GUEST', true],
    [
      'one shared with them to add to',
      { ...SHARED, collaborators: [{ personId: ME, canAddItems: true }] },
      'OWNER',
      true,
    ],
    [
      'one shared with them to look at',
      { ...SHARED, collaborators: [{ personId: ME }] },
      'OWNER',
      false,
    ],
    ['a list of a home they are a member of', AT_HOME, 'MEMBER', true],
    ['a list of a home they are a guest of', AT_HOME, 'GUEST', false],
    [
      'one to look at, of a home they are not in',
      {
        ...SHARED,
        home: { id: 'home-2', name: 'Theirs' },
        collaborators: [{ personId: ME }],
      },
      'OWNER',
      false,
    ],
  ] as const)(
    'says whether the person may add to %s',
    (_which, list, role, mayAdd) => {
      const { current } = renderLists([
        anAccount({ id: ME }),
        aHome({ id: 'home-1', role }),
        aShoppingList(list),
      ]);

      expect(current.lists.map(({ addRefusal }) => addRefusal)).toEqual([
        mayAdd
          ? undefined
          : translateIn('shoppingList')('shoppingListPicker.noAddPermission', {
              listName: 'Weekly',
            }),
      ]);
    },
  );

  it('refuses no list of a home before the person’s role in it is read', () => {
    const lists = renderLists([anAccount({ id: ME }), aShoppingList(AT_HOME)]);
    const refusals = () => lists.current.lists.map(list => list.addRefusal);
    expect(refusals()).toEqual([undefined]);

    act(() => {
      seedDevice(aHome({ id: 'home-1', role: 'GUEST' }));
    });

    expect(refusals()).toEqual([expect.any(String)]);
  });

  it('shows a list the feed lands while it is mounted', () => {
    const lists = renderLists([weekly]);

    act(() => {
      seedDevice(party);
    });

    expect(lists.current.lists).toHaveLength(2);
  });

  it('calls a read reach with no lists empty', () => {
    expect(renderLists([noShoppingLists]).current.state).toBe('empty');
  });

  it('is loading, not empty, before the feed has read the lists', () => {
    expect(renderLists().current.state).toBe('loading');
  });

  it('returns nothing, and calls it empty, when skipped', () => {
    const lists = renderLists([weekly], true);

    expect(lists.current.lists).toEqual([]);
    expect(lists.current.state).toBe('empty');
  });
});
