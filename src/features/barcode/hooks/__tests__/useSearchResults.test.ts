import { act } from '@testing-library/react-native';
import { aHome } from '#/test-utils/builders/home';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import { counted } from '#/test-utils/countedEvents';
import { inLanguage } from '#/test-utils/inLanguage';
import { ObjectStorage } from '#/test-utils/builders/objectStorage';
import {
  aLookupAnswer,
  productUnits,
  type ProductSeed,
} from '#/test-utils/builders/product';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { CreateItemDocument } from '#operations/item/item.generated';
import {
  ConfirmItemImageUploadDocument,
  CreateImageUploadUrlDocument,
} from '#operations/image/imageUpload.generated';
import { useItemForEdit } from '#features/catalog/hooks/useItemForEdit';
import { GetItemForEditDocument } from '#features/catalog/hooks/useItemForEdit.generated';
import { useBottomSheetState } from '#features/barcode/store/barcodeScannerStore';
import { TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import { translateIn, type TranslationKey } from '#i18n';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { TimeoutError } from '#utils/errors/timeoutError';
import { isRecord } from '#utils/isRecord';
import { ItemByLookupDocument } from '../useSearchResults.generated';
import { useSearchResults } from '../useSearchResults';

const t = translateIn('barcode');

const CODE = '0001112223334';

const OATS: ProductSeed = {
  id: 'item-oats',
  name: 'Oat Milk',
  names: { es: 'Bebida de avena' },
};

/** Which lookup a request is: the barcode's, else the store SKU's. */
const byBarcode = (variables: Record<string, unknown>) =>
  isRecord(variables.lookup) && 'barcode' in variables.lookup;

/** A server that finds `upc` by its barcode and `sku` as a store SKU. */
const lookingUp = ({
  upc,
  sku,
}: { upc?: ProductSeed; sku?: ProductSeed } = {}) =>
  new EdgeServer().answersFrom(ItemByLookupDocument, variables =>
    aLookupAnswer(byBarcode(variables) ? upc : sku),
  );

interface Scan {
  code?: string;
  format?: string;
  pantryId?: string;
  pricesListId?: string;
  seed?: Seed[];
  buildFlags?: { storeShelfPrices: boolean };
}

/** The scan's result, and the new-item sheet it opens or closes. */
const scan = (
  server: EdgeServer,
  {
    code = CODE,
    format = 'ean-13',
    pantryId,
    pricesListId,
    seed,
    buildFlags,
  }: Scan = {},
) =>
  renderHookOnDevice(
    () => ({
      ...useSearchResults(
        code,
        format,
        pantryId,
        pricesListId ? { id: pricesListId, withPrices: true } : undefined,
        'pantry',
      ),
      sheetOpen: useBottomSheetState().scannerSheetVisible,
    }),
    { link: server.link, seed, buildFlags },
  );

const lookupsSent = (server: EdgeServer) =>
  server.requestsFor(ItemByLookupDocument);

const LICENSED = {
  text: 'Open Food Facts',
  license: 'CC BY-SA 3.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
  sourceUrl: 'https://world.openfoodfacts.org/product/0001112223334',
};

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({ isOnline: true, apiReachable: true });
});

describe('a scanned code', () => {
  it("is searched for until the lookup answers, then shows the product, named in the app's language", async () => {
    const server = lookingUp({ upc: OATS }).holds(ItemByLookupDocument);
    const { result } = scan(server);

    expect(result.current).toMatchObject({
      loading: true,
      item: null,
      error: null,
      sheetOpen: false,
    });
    expect(counted('barcode_scanned')).toEqual([]);

    await server.release();

    expect(result.current).toMatchObject({
      loading: false,
      item: { id: 'item-oats', name: 'Oat Milk', upc: CODE },
      error: null,
      sheetOpen: false,
    });
    expect(counted('barcode_scanned')).toEqual([
      { source: 'pantry', result: 'matched' },
    ]);
    await inLanguage('es', () => {
      expect(result.current.item?.name).toBe('Bebida de avena');
    });
  });

  it('starts with the new-item sheet closed, whatever the last scan left', async () => {
    const unknown = lookingUp();
    const last = scan(unknown, { code: 'UNKNOWN' });
    await unknown.answered(ItemByLookupDocument, 2);
    expect(last.result.current.sheetOpen).toBe(true);
    last.unmount();

    const { result } = scan(lookingUp().holds(ItemByLookupDocument));

    expect(result.current.sheetOpen).toBe(false);
  });

  // The API matches every spelling of one code (UPC-A, EAN-13 with a leading
  // zero, UPC-E), so the lookup sends what the camera read; a format it does
  // not name is left for the API to detect.
  it.each([
    ['0012345678905', 'ean-13', 'EAN_13'],
    ['012345678905', 'upc-a', 'UPC_A'],
    ['012345678905', 'unknown-format', undefined],
  ])('looks up %s (%s) as scanned', async (code, format, upcFormat) => {
    const server = lookingUp({ upc: OATS });
    scan(server, { code, format });
    await server.answered(ItemByLookupDocument);

    const [sent] = lookupsSent(server);
    expect(sent?.lookup).toEqual({ barcode: { code, format: upcFormat } });
  });

  it('is looked up as a store SKU when no barcode matches', async () => {
    const server = lookingUp({ sku: { id: 'item-sku', name: 'Store Oats' } });
    const { result } = scan(server, { code: 'SKU123' });
    await server.answered(ItemByLookupDocument, 2);

    expect(lookupsSent(server)[1]?.lookup).toEqual({
      storeSku: { sku: 'SKU123' },
    });
    expect(result.current).toMatchObject({
      loading: false,
      item: { id: 'item-sku', name: 'Store Oats' },
      sheetOpen: false,
    });
  });

  it('opens the new-item sheet when neither lookup finds it', async () => {
    const server = lookingUp();
    const { result } = scan(server);
    await server.answered(ItemByLookupDocument, 2);

    expect(result.current).toMatchObject({
      loading: false,
      item: null,
      error: null,
      sheetOpen: true,
    });
    expect(counted('barcode_scanned')).toEqual([
      { source: 'pantry', result: 'unmatched' },
    ]);
  });

  // Between the barcode's miss and the SKU's answer nothing is known yet.
  it('stays searching until the SKU lookup answers', async () => {
    const server = lookingUp().holds(ItemByLookupDocument, {
      when: variables => !byBarcode(variables),
    });
    const { result } = scan(server);
    await server.answered(ItemByLookupDocument);
    await server.receives(ItemByLookupDocument, 2);

    expect(result.current).toMatchObject({ loading: true, sheetOpen: false });

    await server.release();

    expect(result.current).toMatchObject({ loading: false, sheetOpen: true });
  });
});

describe('what the lookup asks for', () => {
  it.each<[string, Scan, Record<string, unknown>]>([
    [
      'the unit the destination pantry counts it in',
      { pantryId: 'pantry-7' },
      { pantryId: 'pantry-7', withShelfPrices: false },
    ],
    // The household's alerts ride the lookup, so the scan asks once.
    [
      "the household's alerts, in a home",
      { seed: [aHome({ id: 'home-1' })] },
      { homeId: 'home-1', withHome: true, withPrices: false },
    ],
    // Store mode's price lines ride it too, with the list they are compared at.
    [
      "what the list's household paid, in store mode",
      {
        pricesListId: 'list-1',
        seed: [
          aHome({ id: 'home-2' }),
          aHome({ id: 'home-1' }),
          aShoppingList({
            id: 'list-1',
            home: { id: 'home-2', name: 'Cabin' },
          }),
        ],
      },
      {
        homeId: 'home-2',
        withHome: true,
        withPrices: true,
        withShelfPrices: true,
      },
    ],
    // A store's shelf price is no household's: it rides with or without one.
    [
      'the shelf price at each store, in store mode with no home',
      { pricesListId: 'list-1' },
      { withShelfPrices: true },
    ],
    [
      'no shelf price from a build that offers none',
      { pricesListId: 'list-1', buildFlags: { storeShelfPrices: false } },
      { withShelfPrices: false },
    ],
  ])('%s', async (_name, visit, asked) => {
    const server = lookingUp({ upc: OATS });
    scan(server, visit);
    await server.answered(ItemByLookupDocument);

    expect(lookupsSent(server)[0]).toMatchObject(asked);
  });
});

describe("the scanned barcode's own pack", () => {
  it.each<[string, Omit<ProductSeed, 'id'>, Record<string, unknown>]>([
    // A barcode names one pack of the item: what the scan shows, and what an
    // add stores, is that pack's own size and brand.
    [
      'is its record, brand and size',
      {
        conceptIds: ['concept-milk'],
        record: { id: 'off-1', upc: CODE, source: 'OPENFOODFACTS' },
        brand: { id: 'brand-pack', name: 'Pack Brand', partOf: 'Big Foods' },
        netWeight: { value: 30, unit: 'ml', kind: 'SERVING' },
        countsIn: { symbol: 'can' },
      },
      {
        conceptIds: ['concept-milk'],
        variationId: 'off-1',
        source: 'OPENFOODFACTS',
        brandId: 'brand-pack',
        brandName: 'Pack Brand',
        brandParentName: 'Big Foods',
        netWeight: 30,
        netWeightKind: 'SERVING',
        displayUnit: { id: 'unit-ml', name: 'ml', symbol: 'ml' },
        trackingUnit: {
          id: 'unit-can',
          name: 'can',
          symbol: 'can',
          type: 'COUNT',
        },
      },
    ],
    [
      'is listed in the unit the item is counted in by preference',
      { preferredUnit: 'can' },
      { preferredUnit: expect.objectContaining({ id: 'unit-can' }) },
    ],
    [
      'reads its size in each unit system',
      {
        packageSize: {
          value: 1360.78,
          unit: 'g',
          metric: { value: 1.36, unit: 'kg' },
          imperial: { value: 3, unit: 'lb' },
        },
      },
      {
        packageSize: expect.objectContaining({
          value: 1360.78,
          metric: expect.objectContaining({ value: 1.36, symbol: 'kg' }),
          imperial: expect.objectContaining({ value: 3, symbol: 'lb' }),
        }),
      },
    ],
    // `imageUrl` is the primary photo's thumbnail, which an edit form starts
    // from; the card shows the photo's original, with its credit.
    [
      'shows its first photo, with its credit',
      {
        imageUrl: 'https://cdn.test/front-thumb.jpg',
        photos: [{ url: 'https://cdn.test/front.jpg', credit: LICENSED }],
      },
      {
        imageUrl: 'https://cdn.test/front-thumb.jpg',
        image: {
          url: 'https://cdn.test/front.jpg',
          credit: expect.objectContaining(LICENSED),
        },
      },
    ],
    [
      'shows an item with no photos by its only image and credit',
      { imageUrl: 'https://cdn.test/only.jpg', imageCredit: LICENSED },
      {
        image: {
          url: 'https://cdn.test/only.jpg',
          credit: expect.objectContaining(LICENSED),
        },
      },
    ],
  ])('%s', async (_name, product, shown) => {
    const scanned = { ...OATS, ...product };
    const server = lookingUp({ upc: scanned });
    const { result } = scan(server, { seed: [productUnits(scanned)] });
    await server.answered(ItemByLookupDocument);

    expect(result.current.item).toMatchObject(shown);
  });
});

describe('a failed lookup', () => {
  it.each<[string, Error, TranslationKey<'barcode'>]>([
    [
      'shows the connection copy for a failed fetch',
      new NetworkRequestError('Network request failed'),
      'errors.networkError',
    ],
    [
      'shows the connection copy for a request timeout',
      new TimeoutError('Request timeout after 10000ms', 10000),
      'errors.networkError',
    ],
    [
      "shows the app's retry copy for a server failure, never its message",
      new Error('Server error'),
      'errors.codes.genericRetry',
    ],
  ])('%s', async (_name, failure, copy) => {
    const server = lookingUp({ sku: OATS }).fails(
      ItemByLookupDocument,
      failure,
    );
    const { result } = scan(server);
    await server.answered(ItemByLookupDocument);

    expect(result.current).toMatchObject({
      error: t(copy),
      loading: false,
      item: null,
    });
    expect(counted('barcode_scanned')).toEqual([
      { source: 'pantry', result: 'failed' },
    ]);
  });

  // The product may well exist, so a failure offers a retry, never the
  // new-item form, and the SKU lookup that would answer "none" is not asked.
  it('opens no new-item sheet and asks for no SKU', async () => {
    const server = lookingUp({ sku: OATS }).fails(
      ItemByLookupDocument,
      new NetworkRequestError('Network request failed'),
    );
    const { result } = scan(server);
    await server.answered(ItemByLookupDocument);

    expect(lookupsSent(server)).toHaveLength(1);
    expect(result.current.sheetOpen).toBe(false);
  });

  it('opens no new-item sheet on the "none" an earlier scan was told', async () => {
    const server = lookingUp();
    const { result, rerender } = renderHookOnDevice(
      ({ code }: { code: string }) => ({
        ...useSearchResults(code, 'ean-13'),
        sheetOpen: useBottomSheetState().scannerSheetVisible,
      }),
      { link: server.link, realLinks: true, initialProps: { code: CODE } },
    );
    await server.answered(ItemByLookupDocument, 2);
    expect(result.current.sheetOpen).toBe(true);
    rerender({ code: 'ANOTHER' });
    await server.answered(ItemByLookupDocument, 4);
    server.fails(
      ItemByLookupDocument,
      aRefusal(TopLevelErrorCode.InternalServerError),
      { when: variables => !byBarcode(variables) },
    );

    rerender({ code: CODE });
    await server.answered(ItemByLookupDocument, 6);

    expect(result.current).toMatchObject({
      error: t('errors.codes.genericRetry'),
      sheetOpen: false,
    });
  });

  // Offline the device answers an uncached read itself: the failure is the
  // connection's, and stays so once the connection comes back.
  it('reads as the connection while offline, and still once back online', async () => {
    useStore.setState({ isOnline: false, apiReachable: false });
    const server = lookingUp().fails(
      ItemByLookupDocument,
      new Error('Not held on the device'),
    );
    const { result, rerender } = scan(server);
    await server.answered(ItemByLookupDocument);

    expect(result.current.error).toBe(t('errors.networkError'));

    act(() => {
      useStore.setState({ isOnline: true, apiReachable: true });
    });
    rerender({});

    expect(result.current.error).toBe(t('errors.networkError'));
  });
});

describe('an item the new-item form creates', () => {
  const PHOTO = {
    uri: 'file:///front.jpg',
    type: 'image/jpeg',
    fileName: 'front.jpg',
    fileSize: 120_000,
    perspective: 'front',
  };

  /** A server that misses the code, and creates and stores what is sent. */
  const creating = () =>
    lookingUp()
      .answersFrom(CreateItemDocument, ({ input }) => ({
        createItem: {
          __typename: 'CreateItemPayload',
          item: {
            __typename: 'Item',
            id: 'new-item',
            name: isRecord(input) ? String(input.name) : '',
            imageUrl: null,
          },
        },
      }))
      .answers(CreateImageUploadUrlDocument, {
        createImageUploadUrl: {
          __typename: 'CreateImageUploadUrlPayload',
          url: 'https://store.example/upload',
          key: 'items/new-item/front.jpg',
          fields: [],
        },
      })
      .answers(ConfirmItemImageUploadDocument, {
        confirmItemImageUpload: {
          __typename: 'ConfirmItemImageUploadPayload',
          url: 'https://cdn.test/new-item.jpg',
          item: {
            __typename: 'Item',
            id: 'new-item',
            imageUrl: 'https://cdn.test/new-item.jpg',
          },
          pantryItems: [],
          shoppingListItems: [],
        },
      });

  const refusing = (path: string) =>
    lookingUp().answers(CreateItemDocument, {
      createItem: {
        __typename: 'ValidationError',
        code: 'VALIDATION_FAILED',
        message: 'refused',
        issues: [{ path }],
      },
    });

  /** The scan of a code neither lookup knows, its new-item sheet open. */
  const missed = async (server: EdgeServer) => {
    const view = scan(server, { code: 'UNKNOWN' });
    await server.answered(ItemByLookupDocument, 2);
    return view;
  };

  let storage: ObjectStorage;
  beforeEach(() => {
    storage = new ObjectStorage();
  });
  afterEach(() => storage.restore());

  it('is shown with the brand typed, and the sheet closes', async () => {
    const server = creating();
    const { result } = await missed(server);
    expect(result.current.sheetOpen).toBe(true);

    await act(async () => {
      await result.current.handleAddItem({
        name: 'New Oats',
        brandName: 'Home Brand',
        selectedImages: [],
      });
    });

    expect(server.requestsFor(CreateItemDocument)).toEqual([
      { input: expect.objectContaining({ name: 'New Oats' }) },
    ]);
    expect(result.current).toMatchObject({
      item: {
        id: 'new-item',
        name: 'New Oats',
        upc: 'UNKNOWN',
        brandName: 'Home Brand',
      },
      sheetOpen: false,
    });
  });

  // Read live by its id, so an edit made after the create reaches the card.
  it('follows a later change to the item', async () => {
    const server = creating()
      .holds(GetItemForEditDocument)
      .answers(GetItemForEditDocument, {
        item: { __typename: 'Item', id: 'new-item', name: 'Oat Drink' },
      });
    const { result } = renderHookOnDevice(
      () => {
        useItemForEdit('new-item');
        return useSearchResults('UNKNOWN', 'ean-13');
      },
      { link: server.link },
    );
    await server.answered(ItemByLookupDocument, 2);
    await act(async () => {
      await result.current.handleAddItem({
        name: 'New Oats',
        selectedImages: [],
      });
    });
    expect(result.current.item?.name).toBe('New Oats');

    await server.release(GetItemForEditDocument);

    expect(result.current.item?.name).toBe('Oat Drink');
  });

  it('gets its photos uploaded to the item it created, each at its angle, and shows the first', async () => {
    const server = creating();
    const { result } = await missed(server);

    await act(async () => {
      await result.current.handleAddItem({
        name: 'New Oats',
        selectedImages: [
          PHOTO,
          { ...PHOTO, uri: 'file:///b.jpg', perspective: 'back' },
        ],
      });
    });

    expect(server.requestsFor(ConfirmItemImageUploadDocument)).toEqual([
      {
        input: expect.objectContaining({
          itemId: 'new-item',
          perspective: 'FRONT',
        }),
      },
      {
        input: expect.objectContaining({
          itemId: 'new-item',
          perspective: 'BACK',
        }),
      },
    ]);
    expect(result.current.item?.imageUrl).toBe('https://cdn.test/new-item.jpg');
  });

  it('creates the item with no photo, then uploads front and back to it, the starred back its main', async () => {
    let primary: string | null = null;
    const server = creating().answersFrom(
      ConfirmItemImageUploadDocument,
      ({ input }) => {
        const url = `https://cdn.test/${
          isRecord(input) ? String(input.perspective) : ''
        }.jpg`;
        // The first photo takes the empty primary slot; a later one only when starred.
        if (isRecord(input) && (!primary || input.shouldMakePrimary === true))
          primary = url;
        return {
          confirmItemImageUpload: {
            __typename: 'ConfirmItemImageUploadPayload',
            url,
            item: { __typename: 'Item', id: 'new-item', imageUrl: primary },
            pantryItems: [],
            shoppingListItems: [],
          },
        };
      },
    );
    const { result } = await missed(server);

    await act(async () => {
      await result.current.handleAddItem({
        name: 'New Oats',
        selectedImages: [
          PHOTO,
          {
            ...PHOTO,
            uri: 'file:///back.jpg',
            perspective: 'back',
            isPrimary: true,
          },
        ],
      });
    });

    const [created] = server.requestsFor(CreateItemDocument);
    expect(created?.input).not.toHaveProperty('media');
    const [front, back, ...more] = server.requestsFor(
      ConfirmItemImageUploadDocument,
    );
    expect(more).toEqual([]);
    expect(front?.input).toMatchObject({
      itemId: 'new-item',
      perspective: 'FRONT',
    });
    expect(front?.input).not.toMatchObject({ shouldMakePrimary: true });
    expect(back?.input).toMatchObject({
      itemId: 'new-item',
      perspective: 'BACK',
      shouldMakePrimary: true,
    });
    expect(result.current.item?.imageUrl).toBe('https://cdn.test/BACK.jpg');
  });

  it('hands an invalid barcode back to the form, not an alert', async () => {
    const server = refusing('productDetails.primaryUpc');
    const { result } = await missed(server);

    let refusal: unknown;
    await act(async () => {
      refusal = await result.current.handleAddItem({
        name: 'New Oats',
        upc: '012345678901',
        selectedImages: [],
      });
    });

    expect(refusal).toEqual({
      field: 'upc',
      message: t('errors.field.primaryUpc'),
    });
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(result.current.item).toBeNull();
  });

  it('alerts any other refusal, and uploads none of its photos', async () => {
    const server = refusing('name');
    const { result } = await missed(server);

    let refusal: unknown = 'unset';
    await act(async () => {
      refusal = await result.current.handleAddItem({
        name: 'New Oats',
        selectedImages: [PHOTO],
      });
    });

    expect(refusal).toBeUndefined();
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(server.requestsFor(CreateImageUploadUrlDocument)).toEqual([]);
  });
});
