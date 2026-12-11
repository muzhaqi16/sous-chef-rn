import { act } from '@testing-library/react-native';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { ImageSet } from '#domain/image';
import { usePantryItemsIn } from '#entities/pantryItem/pantryItemData';
import { requirePlatform } from '#platform/install';
import { usePantryImagePreload } from '../usePantryImagePreload';

const prefetch = jest
  .spyOn(requirePlatform('imagePrefetch'), 'prefetch')
  .mockImplementation(() => {});

const CATALOG = 'https://cdn.example.com/catalog/bananas.jpg';
const HOUSEHOLD = 'https://cdn.example.com/household/bananas.jpg';

beforeEach(() => {
  prefetch.mockClear();
});

/** Resolves once the photos are warmed: the list warms them once it is idle. */
const warmed = () =>
  new Promise<void>(resolve => {
    prefetch.mockImplementationOnce(() => resolve());
  });

/** Warms the photos of the pantry's one stack, as the list shows it. */
const preloadOf = (image: Partial<ImageSet>) =>
  renderHookOnDevice(
    () => usePantryImagePreload(usePantryItemsIn('p1') ?? []),
    {
      seed: [
        aPantry({ id: 'p1', items: [aPantryItem({ id: 'stack-1', image })] }),
      ],
    },
  );

describe('usePantryImagePreload', () => {
  // The row leads with the household's photo, so that is the one to warm.
  it("warms the household's photo over the catalog's", async () => {
    const done = warmed();
    preloadOf({
      originalUrl: CATALOG,
      entryImage: { url: HOUSEHOLD, source: 'HOUSEHOLD' },
    });
    await act(() => done);

    expect(prefetch).toHaveBeenCalledWith([HOUSEHOLD]);
  });

  it("warms the catalog's photo when the household chose none", async () => {
    const done = warmed();
    preloadOf({ originalUrl: CATALOG });
    await act(() => done);

    expect(prefetch).toHaveBeenCalledWith([CATALOG]);
  });
});
