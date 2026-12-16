import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { BrandListView } from '#features/profile/hooks/useBrandLists';
import { ProductBrandListingsDocument } from '../useProductBrandListings.generated';
import { useProductBrandListings } from '../useProductBrandListings';

const ITEM = 'jif-creamy';

/** A match as the server reads it: the list and entry it reached, by key. */
const match = (listId: string, entryId: string, viaParent: boolean) => ({
  brandList: { id: listId },
  entry: { id: entryId },
  isMatchedViaParent: viaParent,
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
): BrandListView => ({ id, name, isEnabled: enabled, brands });

/** A server that matches the item to these lists' entries. */
const matching = (...matches: ReturnType<typeof match>[]) =>
  new EdgeServer().answers(ProductBrandListingsDocument, {
    item: { id: ITEM, listMatches: matches },
  });

/** The listings for a product scanned as `scannedBrandId`, over `lists`. */
const listings = (
  server: EdgeServer,
  scannedBrandId: string,
  lists: () => readonly BrandListView[] | null,
) =>
  renderHookOnDevice(
    () => useProductBrandListings(ITEM, scannedBrandId, lists()),
    { link: server.link },
  );

describe('the lists a scanned brand is on', () => {
  // Scanned as a Skippy record, so only the item's matches name these lists.
  it("names each switched-on list from its row, the parent it went through, and the user's note", async () => {
    const server = matching(
      match('l-boycott', 'e-1', true),
      match('l-avoid', 'e-2', false),
      match('l-old', 'e-3', false),
    );
    const { result } = listings(server, 'b-skippy', () => [
      list('l-boycott', 'Boycott', true, [
        entry('e-1', 'b-smucker', 'parent company', 'Smucker'),
      ]),
      list('l-avoid', 'Avoid', true, [entry('e-2', 'b-jif', null)]),
      // Switched off on this device since the matches were read.
      list('l-old', 'Old', false, [entry('e-3', 'b-jif', null)]),
    ]);
    await server.answered(ProductBrandListingsDocument);

    expect(server.requestsFor(ProductBrandListingsDocument)).toEqual([
      { itemId: ITEM },
    ]);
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
    const server = matching(match('l-avoid', 'e-2', false));
    const { result } = listings(server, 'b-skippy', () => null);
    await server.answered(ProductBrandListingsDocument);

    expect(result.current.listings).toEqual([]);
  });

  it('shows a list holding the scanned brand before the matches are read', () => {
    const server = new EdgeServer().holds(ProductBrandListingsDocument);
    const { result } = listings(server, 'b-jif', () => [
      list('l-avoid', 'Avoid', true, [entry('e-local', 'b-jif', 'too sweet')]),
      list('l-off', 'Off', false, [entry('e-off', 'b-jif', null)]),
      list('l-other', 'Other', true, [entry('e-x', 'b-skippy', null)]),
    ]);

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
    const server = matching(match('l-boycott', 'e-1', true));
    const { result } = listings(server, 'b-jif', () => [
      list('l-boycott', 'Boycott', true, [
        entry('e-1', 'b-smucker', 'parent company', 'Smucker'),
        entry('e-2', 'b-jif', null),
      ]),
    ]);
    await server.answered(ProductBrandListingsDocument);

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
  it.each<[string, BrandListView[]]>([
    ['a list the user deleted', []],
    [
      'a brand the user took off the list',
      [list('l-avoid', 'Avoid', true, [entry('e-9', 'b-nutella', null)])],
    ],
  ])('drops a match on %s', async (_change, changed) => {
    const server = matching(match('l-avoid', 'e-2', false));
    let lists = [list('l-avoid', 'Avoid', true, [entry('e-2', 'b-jif', null)])];
    const { result, rerender } = listings(server, 'b-skippy', () => lists);
    await server.answered(ProductBrandListingsDocument);
    expect(result.current.listings).toHaveLength(1);

    lists = changed;
    rerender(undefined);

    expect(result.current.listings).toEqual([]);
  });
});
