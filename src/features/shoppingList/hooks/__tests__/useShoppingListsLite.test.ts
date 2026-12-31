import { act } from '@testing-library/react-native';
import { aHome } from '#/test-utils/builders/home';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import {
  aShoppingList,
  noShoppingLists,
} from '#/test-utils/builders/shoppingList';
import { ListStatus } from '#graphql/generated/schemaTypes';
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
