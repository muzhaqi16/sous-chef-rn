import {
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import { ProductBrandListingsDocument } from '../useProductBrandListings.generated';
import type { BrandListView } from '#features/profile/hooks/useBrandLists';
import { useProductBrandListings } from '../useProductBrandListings';

/** A match as the server reads it: the list and entry it reached, by key. */
const match = (listId: string, entryId: string, viaParent: boolean) => ({
  brandList: { id: listId },
  entry: { id: entryId },
  viaParent,
});

const entry = (
  entryId: string,
  brandId: string,
  reason: string | null,
  name = brandId,
) => ({ entryId, brandId, name, reason });

const list = (
  id: string,
  name: string,
  enabled: boolean,
  brands: ReturnType<typeof entry>[],
): BrandListView => ({ id, name, enabled, brands });

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useProductBrandListings', () => {
  const MATCHED = () =>
    recordMock(ProductBrandListingsDocument, {
      data: {
        item: {
          id: 'jif-creamy',
          listMatches: [
            match('l-boycott', 'e-1', true),
            match('l-avoid', 'e-2', false),
            match('l-old', 'e-3', false),
          ],
        },
      },
    });

  it("names each switched-on list from its row, the parent it went through, and the user's note", async () => {
    const mock = MATCHED();
    // Scanned as a Skippy record, so only the item's matches name these lists.
    const { result } = renderHookWithApollo(
      () =>
        useProductBrandListings('jif-creamy', 'b-skippy', [
          list('l-boycott', 'Boycott', true, [
            entry('e-1', 'b-smucker', 'parent company', 'Smucker'),
          ]),
          list('l-avoid', 'Avoid', true, [entry('e-2', 'b-jif', null)]),
          // Switched off on this device since the matches were read.
          list('l-old', 'Old', false, [entry('e-3', 'b-jif', null)]),
        ]),
      { operationMocks: [mock.mock] },
    );

    await drainTimers();
    expect(result.current.listings).toEqual([
      {
        key: 'l-boycott:e-1',
        listName: 'Boycott',
        viaParent: 'Smucker',
        reason: 'parent company',
      },
      { key: 'l-avoid:e-2', listName: 'Avoid', viaParent: null, reason: null },
    ]);
  });

  it("names no match until the user's lists are held", async () => {
    const mock = MATCHED();
    const { result } = renderHookWithApollo(
      () => useProductBrandListings('jif-creamy', 'b-skippy', null),
      { operationMocks: [mock.mock] },
    );

    await drainTimers();
    expect(mock.fired).toHaveLength(1);
    expect(result.current.listings).toEqual([]);
  });

  it('shows a list holding the scanned brand before the matches are read again', () => {
    const { result } = renderHookWithApollo(
      () =>
        useProductBrandListings('jif-creamy', 'b-jif', [
          list('l-avoid', 'Avoid', true, [
            entry('e-local', 'b-jif', 'too sweet'),
          ]),
          list('l-off', 'Off', false, [entry('e-off', 'b-jif', null)]),
          list('l-other', 'Other', true, [entry('e-x', 'b-skippy', null)]),
        ]),
      { operationMocks: [] },
    );

    expect(result.current.listings).toEqual([
      {
        key: 'l-avoid:e-local',
        listName: 'Avoid',
        viaParent: null,
        reason: 'too sweet',
      },
    ]);
  });

  it("takes the list's own entry for the brand over a match through its parent", async () => {
    const mock = recordMock(ProductBrandListingsDocument, {
      data: {
        item: {
          id: 'jif-creamy',
          listMatches: [match('l-boycott', 'e-1', true)],
        },
      },
    });
    const { result } = renderHookWithApollo(
      () =>
        useProductBrandListings('jif-creamy', 'b-jif', [
          list('l-boycott', 'Boycott', true, [
            entry('e-1', 'b-smucker', 'parent company', 'Smucker'),
            entry('e-2', 'b-jif', null),
          ]),
        ]),
      { operationMocks: [mock.mock] },
    );

    await drainTimers();
    expect(mock.fired).toHaveLength(1);
    expect(result.current.listings).toEqual([
      {
        key: 'l-boycott:e-2',
        listName: 'Boycott',
        viaParent: null,
        reason: null,
      },
    ]);
  });

  // The user sees the match, then changes the list from the scan result.
  describe('once the user has changed their lists', () => {
    const avoidMatch = () =>
      recordMock(ProductBrandListingsDocument, {
        data: {
          item: {
            id: 'jif-creamy',
            listMatches: [match('l-avoid', 'e-2', false)],
          },
        },
      });
    const AVOID_HOLDING_JIF = list('l-avoid', 'Avoid', true, [
      entry('e-2', 'b-jif', null),
    ]);

    // Scanned as a Skippy record, so only the item's match can name Avoid.
    const renderListings = (lists: BrandListView[] | null) => {
      const mock = avoidMatch();
      const hook = renderHookWithApollo(
        (props: { lists: BrandListView[] | null }) =>
          useProductBrandListings('jif-creamy', 'b-skippy', props.lists),
        { operationMocks: [mock.mock], initialProps: { lists } },
      );
      return hook;
    };

    it('drops a match on a list the user deleted', async () => {
      const { result, rerender } = renderListings([AVOID_HOLDING_JIF]);
      await drainTimers();
      expect(result.current.listings).toHaveLength(1);

      rerender({ lists: [] });

      expect(result.current.listings).toEqual([]);
    });

    it('drops a match whose brand the user took off the list', async () => {
      const { result, rerender } = renderListings([AVOID_HOLDING_JIF]);
      await drainTimers();
      expect(result.current.listings).toHaveLength(1);

      rerender({
        lists: [
          list('l-avoid', 'Avoid', true, [entry('e-9', 'b-nutella', null)]),
        ],
      });

      expect(result.current.listings).toEqual([]);
    });

    it('keeps a match the list still holds', async () => {
      const { result } = renderListings([AVOID_HOLDING_JIF]);

      await drainTimers();
      expect(result.current.listings).toHaveLength(1);
      expect(result.current.listings).toEqual([
        {
          key: 'l-avoid:e-2',
          listName: 'Avoid',
          viaParent: null,
          reason: null,
        },
      ]);
    });
  });
});
