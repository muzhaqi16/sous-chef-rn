import { requirePlatform } from '#platform/install';
import { renderHook } from '@testing-library/react-native';
import { landListSeed } from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import { heldStacks, landPantry } from '#/test-utils/fixtures/pantryFixtures';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { EntryImageSource } from '#graphql/generated/schemaTypes';
import { usePantryImagePreload } from '../usePantryImagePreload';

const prefetch = jest
  .spyOn(requirePlatform('imagePrefetch'), 'prefetch')
  .mockImplementation(() => {});

const CATALOG = 'https://cdn.example.com/catalog/bananas.jpg';
const HOUSEHOLD = 'https://cdn.example.com/household/bananas.jpg';

holdListsInReplica();

/** The pantry's one stack as the device holds it, `image` its household photo. */
function heldWith(image: object | null) {
  landPantry({ id: 'p1', items: [{ id: 'stack-1' }] });
  landListSeed([
    {
      __typename: 'PantryItem',
      id: 'stack-1',
      version: 2,
      image,
      item: {
        __typename: 'Item',
        id: 'bananas',
        imageUrl: CATALOG,
        images: [],
      },
    },
  ]);
  return heldStacks('p1');
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  prefetch.mockClear();
});

describe('usePantryImagePreload', () => {
  // The row leads with the household's photo, so that is the one to warm.
  it("warms the household's photo over the catalog's", async () => {
    const nodes = heldWith({
      __typename: 'EntryImage',
      url: HOUSEHOLD,
      source: EntryImageSource.Household,
      catalogImageId: null,
    });

    renderHook(() => usePantryImagePreload(nodes));

    await drainTimers();
    expect(prefetch).toHaveBeenCalledWith([HOUSEHOLD]);
  });

  it("warms the catalog's photo when the household chose none", async () => {
    const nodes = heldWith(null);

    renderHook(() => usePantryImagePreload(nodes));

    await drainTimers();
    expect(prefetch).toHaveBeenCalledWith([CATALOG]);
  });
});
