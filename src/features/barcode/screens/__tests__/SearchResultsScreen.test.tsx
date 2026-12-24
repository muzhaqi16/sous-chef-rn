import { act, screen, userEvent } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { aLookupAnswer, type ProductSeed } from '#/test-utils/builders/product';
import type { Seed } from '#/test-utils/builders/seed';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import {
  EdgeServer,
  renderScreenOnDevice,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { isRecord } from '#utils/isRecord';
import { useStore } from '#store';
import { translateIn, type TranslationKey } from '#i18n';
import { ItemByLookupDocument } from '#features/barcode/hooks/useSearchResults.generated';
import { barcodeTestIDs } from '#features/barcode/testIDs';
import { StoreShelfPricesDocument } from '#features/catalog/hooks/useStoreShelfPrices.generated';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { CreateImageUploadUrlDocument } from '#operations/image/imageUpload.generated';
import { CreateItemDocument } from '#operations/item/item.generated';
import { barcodeScreens } from '../registration';

const t = translateIn('barcode');

/** The scanner the result was pushed over, which shows its route's name. */
const SCANNER = { name: 'BarcodeScanner' };

const BARCODE = '051500255162';

const OAT_MILK: ProductSeed = { id: 'item-1', name: 'Oat Milk' };

/** A server that finds `upc` by the barcode and `sku` as a store SKU. */
const lookingUp = ({
  upc,
  sku,
}: { upc?: ProductSeed; sku?: ProductSeed } = {}) =>
  new EdgeServer().answersFrom(ItemByLookupDocument, variables =>
    aLookupAnswer(
      isRecord(variables.lookup) && 'barcode' in variables.lookup ? upc : sku,
    ),
  );

interface Visit {
  source?: 'pantry' | 'shoppingList' | 'storeMode';
  server?: EdgeServer;
  pricesOn?: boolean;
  seed?: readonly Seed[];
}

/** The result screen for the barcode, on a device in the person's home. */
function openResults({
  source = 'pantry',
  server = lookingUp({ upc: OAT_MILK }),
  pricesOn = true,
  seed = [],
}: Visit = {}) {
  renderScreenOnDevice(
    barcodeScreens.SearchResults,
    {
      name: 'SearchResults',
      params: {
        barcode: BARCODE,
        format: 'ean-13',
        source,
        pantryId: 'pantry-1',
        shoppingListId: 'list-1',
      },
    },
    {
      from: SCANNER,
      seed: [anAccount({ pricesOn }), aHome({ id: 'home-1' }), ...seed],
      link: server.link,
    },
  );
  return server;
}

/** As `openResults`, once the barcode's lookup has answered. */
const openFound = async (visit: Visit = {}) => {
  const server = openResults(visit);
  await server.answered(ItemByLookupDocument);
  return server;
};

const lookupsSent = (server: EdgeServer) =>
  server.requestsFor(ItemByLookupDocument);

const formIsOpen = () =>
  screen.queryByTestId(catalogTestIDs.addItemFormSubmit) !== null;

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({ isOnline: true, apiReachable: true });
});

describe('a scanned code', () => {
  it('says it is searching until the lookup answers', () => {
    openResults({ server: new EdgeServer().holds(ItemByLookupDocument) });

    expect(screen.getByLabelText(t('searchResults.searching'))).toBeTruthy();
  });

  it('shows the product found', async () => {
    await openFound();

    expect(screen.getByText('Oat Milk')).toBeTruthy();
  });

  // A miss opens the new-item form by itself; the page offers it again.
  it('says the code is unknown, and offers to add it', async () => {
    const server = openResults({ server: lookingUp() });
    await server.answered(ItemByLookupDocument, 2);
    expect(formIsOpen()).toBe(true);
    const user = userEvent.setup();

    await user.press(screen.getByTestId(catalogTestIDs.addItemFormClose));
    expect(formIsOpen()).toBe(false);
    expect(screen.getByText(t('barcode.itemNotFound'))).toBeTruthy();
    await user.press(screen.getByText(t('labels.addItem')));

    expect(formIsOpen()).toBe(true);
  });

  it('says a lookup failed, and looks again on retry', async () => {
    const server = await openFound({
      server: lookingUp({ upc: OAT_MILK }).fails(
        ItemByLookupDocument,
        new Error('Network request failed'),
        { times: 1 },
      ),
    });

    expect(screen.getByText(t('errors.searchFailed'))).toBeTruthy();
    await userEvent.setup().press(screen.getByText(t('labels.tryAgain')));
    await server.answered(ItemByLookupDocument, 2);

    expect(screen.getByText('Oat Milk')).toBeTruthy();
  });

  it.each<[string, Visit, boolean]>([
    ['in store mode', { source: 'storeMode' }, true],
    [
      'in store mode with prices off',
      { source: 'storeMode', pricesOn: false },
      false,
    ],
    ['outside store mode', { source: 'shoppingList' }, false],
  ])(
    'asks for prices only where they show: %s',
    async (_name, visit, asked) => {
      const server = await openFound(visit);

      expect(lookupsSent(server)[0]?.withPrices === true).toBe(asked);
    },
  );
});

// The store-mode lookup carries the shelf prices, so the card asks for none.
describe('a scan in store mode', () => {
  it('shows the shelf prices the lookup answered, asking for them once', async () => {
    const server = await openFound({
      source: 'storeMode',
      server: lookingUp({
        upc: {
          ...OAT_MILK,
          shelfPrices: [{ store: { id: 's-aldi', name: 'ALDI' }, price: 1.99 }],
        },
      }),
      seed: [aShoppingList({ id: 'list-1', currency: 'USD' })],
    });
    await act(async () => undefined);

    expect(
      screen.getByTestId(catalogTestIDs.storeShelfPrice('s-aldi')),
    ).toBeTruthy();
    expect(lookupsSent(server)).toHaveLength(1);
    expect(server.requestsFor(StoreShelfPricesDocument)).toEqual([]);
  });
});

describe('the found product', () => {
  it.each<[string, Partial<ProductSeed>, TranslationKey<'barcode'> | null]>([
    [
      'is offered to its owner as an edit',
      { canEdit: true, canSuggest: false },
      'labels.edit',
    ],
    ['is offered to anyone else as a suggestion', {}, 'labels.suggestEdit'],
    [
      'offers no edit to someone who may do neither',
      { canSuggest: false },
      null,
    ],
  ])('%s', async (_name, rights, label) => {
    await openFound({ server: lookingUp({ upc: { ...OAT_MILK, ...rights } }) });

    const action = screen.queryByTestId(barcodeTestIDs.productEditAction);
    if (label === null) {
      expect(action).not.toBeOnTheScreen();
    } else {
      expect(action).toHaveTextContent(t(label));
    }
  });

  it('opens a new version with its details filled in', async () => {
    await openFound();

    await userEvent.setup().press(screen.getByText(t('barcode.newVersion')));

    expect(formIsOpen()).toBe(true);
    expect(screen.getByDisplayValue('Oat Milk')).toBeTruthy();
  });

  it("creates a new version with none of the scanned item's photos", async () => {
    const server = lookingUp({
      upc: {
        ...OAT_MILK,
        imageUrl: 'https://cdn.test/oat-thumb.jpg',
        photos: [{ url: 'https://cdn.test/oat-front.jpg' }],
      },
    }).answers(CreateItemDocument, {
      createItem: {
        __typename: 'CreateItemPayload',
        item: { __typename: 'Item', id: 'item-variant', imageUrl: null },
      },
    });
    await openFound({ server });
    const user = userEvent.setup();

    await user.press(screen.getByText(t('barcode.newVersion')));
    await user.press(screen.getByTestId(catalogTestIDs.addItemFormSubmit));
    await server.answered(CreateItemDocument);

    const [created] = server.requestsFor(CreateItemDocument);
    expect(created?.input).toMatchObject({ name: 'Oat Milk' });
    expect(created?.input).not.toHaveProperty('media');
    expect(server.requestsFor(CreateImageUploadUrlDocument)).toEqual([]);
  });
});

describe('the header', () => {
  it('scans another', async () => {
    await openFound();

    await userEvent
      .setup()
      .press(screen.getByLabelText(t('labels.scanAnother')));

    expect(screen.getByText(standInText('BarcodeScanner'))).toBeVisible();
  });
});
