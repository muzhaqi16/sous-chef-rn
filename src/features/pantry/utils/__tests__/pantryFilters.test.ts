import type { StorageState } from '#entities/pantryItem/domain/pantryItem';
import { filterByLocation } from '../pantryFilters';

interface Stack {
  id: string;
  storageState: StorageState | null;
  storageLocation: { id: string } | null;
}

describe('filterByLocation', () => {
  const items: Stack[] = [
    { id: '1', storageState: 'REFRIGERATED', storageLocation: null },
    { id: '2', storageState: 'FROZEN', storageLocation: null },
    { id: '3', storageState: 'AMBIENT', storageLocation: null },
    { id: '4', storageState: null, storageLocation: null },
    {
      id: '5',
      storageState: 'REFRIGERATED',
      storageLocation: { id: 'loc-1' },
    },
  ];

  it('returns all items for "all" filter', () => {
    expect(filterByLocation(items, 'all')).toEqual(items);
  });

  it('filters by fridge (Refrigerated)', () => {
    const result = filterByLocation(items, 'fridge');
    expect(result.map(i => i.id)).toEqual(['1', '5']);
  });

  it('filters by freezer (Frozen)', () => {
    const result = filterByLocation(items, 'freezer');
    expect(result.map(i => i.id)).toEqual(['2']);
  });

  it('filters by pantry (Ambient only, matching the badge count)', () => {
    const result = filterByLocation(items, 'pantry');
    expect(result.map(i => i.id)).toEqual(['3']);
  });

  it('puts an item with no storage state in no location tab', () => {
    // Item 4 has no state. It is not a location, so it belongs under "All"
    // only — the same treatment fridge and freezer already give it. Counting it
    // as Pantry put 7 rows under a badge that read 2.
    for (const filter of ['fridge', 'freezer', 'pantry']) {
      expect(filterByLocation(items, filter).map(i => i.id)).not.toContain('4');
    }
    expect(filterByLocation(items, 'all').map(i => i.id)).toContain('4');
  });

  it('filters by unassigned (NONE), which has its own tab now', () => {
    const withNone: Stack[] = [
      ...items,
      { id: '6', storageState: 'NONE', storageLocation: null },
    ];
    expect(filterByLocation(withNone, 'unassigned').map(i => i.id)).toEqual([
      '6',
    ]);
    // And it stays out of ambient — the server's AMBIENT filter excludes it, so
    // folding it in here would put rows under a badge that does not count them.
    expect(filterByLocation(withNone, 'pantry').map(i => i.id)).toEqual(['3']);
  });

  it('filters by custom location ID', () => {
    const result = filterByLocation(items, 'loc-1');
    expect(result.map(i => i.id)).toEqual(['5']);
  });

  it('returns empty array when no items match', () => {
    expect(filterByLocation(items, 'non-existent-loc')).toEqual([]);
  });

  it('handles empty items array', () => {
    expect(filterByLocation([], 'fridge')).toEqual([]);
  });
});
