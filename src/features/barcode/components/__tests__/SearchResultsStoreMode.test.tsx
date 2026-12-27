import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { theReference } from '#/test-utils/builders/reference';
import type { UnitType } from '#domain/measure';
import { aHome } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  aListLine,
  aShoppingList,
  type ShoppingListLineSeed,
} from '#/test-utils/builders/shoppingList';
import type { ScannedItem } from '#features/barcode/domain/scannedItem';
import {
  HouseholdUsualUnitPriceDocument,
  StorePriceMemoryDocument,
} from '#features/barcode/hooks/useStorePriceMemory.generated';
import { barcodeTestIDs } from '#features/barcode/testIDs';
import { StoreShelfPricesDocument } from '#features/catalog/hooks/useStoreShelfPrices.generated';
import { catalogTestIDs } from '#features/catalog/testIDs';
import {
  AddItemToShoppingListDocument,
  UpdateShoppingListItemDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { startTrip } from '#features/shoppingList/store/tripStore';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { localizeNumericHint } from '#utils/formatters/number';
import { isRecord } from '#utils/isRecord';
import { SearchResults, type SearchResultsProps } from '../SearchResults';

const t = translateIn('barcode');
const tCatalog = translateIn('catalog');
const tShoppingList = translateIn('shoppingList');

const COUNT: UnitType = 'COUNT';
const JAR = { id: 'unit-jar', name: 'jar', symbol: 'jar', type: COUNT };

const ITEM: ScannedItem = {
  id: 'jif-creamy',
  conceptIds: ['peanut-butter'],
  name: 'Jif Creamy',
  upc: '051500255162',
  canEdit: false,
  canSuggest: true,
  trackingUnit: JAR,
};
const onScanAnother = jest.fn();
const PROPS: SearchResultsProps = {
  item: ITEM,
  onScanAnother,
  source: 'storeMode',
  shoppingListId: 'list-1',
};

const usd = (amount: number) => ({ amount, currencyCode: 'USD' });
/** `amount` US dollars for one of the unit `unitId` names, as the API states a price. */
const usdPer = (amount: number, unitId = JAR.id) => ({
  money: { amount: String(amount), currencyCode: 'USD' },
  per: { value: 1, unitId, unit: { id: unitId } },
});

/** The list's line for the scanned product, a jar at an estimated $3.49. */
const matchedLine = ({ bought = false, withUnit = true } = {}) =>
  aListLine({
    id: 'line-pb',
    name: 'Peanut butter',
    quantity: 1,
    itemId: ITEM.id,
    ...(withUnit && { unit: 'jar' }),
    unitName: 'jar',
    estimate: usd(3.49),
    bought,
    version: 3,
  });

const sentInput = (variables: Record<string, unknown> | undefined) =>
  isRecord(variables?.input) ? variables.input : {};

/** Adds each line under the id the device sent, naming the product scanned. */
const addsLines = (server: EdgeServer) =>
  server.answersFrom(AddItemToShoppingListDocument, ({ input }) => {
    const [sent] =
      isRecord(input) && Array.isArray(input.items) ? input.items : [];
    // The line lands in the unit the add names; one naming no amount lands as
    // one of the unit the product is sold in, a jar: the API's add default.
    const quantity = isRecord(sent) ? sent.quantity : undefined;
    const unit = isRecord(quantity) ? quantity.unit : undefined;
    const unitId = !isRecord(unit)
      ? JAR.id
      : typeof unit.id === 'string'
      ? unit.id
      : `unit-${String(unit.symbol)}`;
    return {
      addItemsToShoppingList: {
        __typename: 'AddItemsToShoppingListPayload',
        results: [
          {
            didSucceed: true,
            item: {
              __typename: 'ShoppingListItem',
              id: isRecord(sent) ? String(sent.id) : '',
              version: 1,
              shoppingList: { __typename: 'ShoppingList', id: 'list-1' },
              item: { __typename: 'Item', id: ITEM.id },
              quantity: { value: 1, unitId, unit: { id: unitId } },
              purchaseInfo: {
                isPurchased: false,
                movedToPantryAt: null,
              },
            },
          },
        ],
      },
    };
  });

/** Ticks each line it is sent, a version on, still naming the product. */
const ticksLines = (server: EdgeServer) =>
  server.answersFrom(UpdateShoppingListItemDocument, ({ input }) => {
    const sent = isRecord(input) ? input : {};
    return {
      updateShoppingListItem: {
        __typename: 'UpdateShoppingListItemPayload',
        shoppingListItem: {
          __typename: 'ShoppingListItem',
          id: String(sent.id),
          version: (typeof sent.version === 'number' ? sent.version : 0) + 1,
          shoppingList: { __typename: 'ShoppingList', id: 'list-1' },
          item: { __typename: 'Item', id: ITEM.id },
          purchaseInfo: { isPurchased: true, movedToPantryAt: null },
        },
      },
    };
  });

/** Refuses every new line, as the API does an add it cannot take. */
const refusesAdds = (server: EdgeServer) =>
  server.answers(AddItemToShoppingListDocument, {
    addItemsToShoppingList: {
      __typename: 'ValidationError',
      code: 'VALIDATION_FAILED',
      message: 'refused',
      issues: [{ path: 'itemName' }],
    },
  });

/** Refuses every tick. */
const refusesTicks = (server: EdgeServer) =>
  server.answers(UpdateShoppingListItemDocument, {
    updateShoppingListItem: {
      __typename: 'ValidationError',
      code: 'VALIDATION_FAILED',
      message: 'refused',
      issues: [{ path: 'purchaseTracking' }],
    },
  });

/** A shop that adds and ticks what it is sent. */
const shop = () => ticksLines(addsLines(new EdgeServer()));

const priceMemory = (server: EdgeServer) =>
  server.answers(StorePriceMemoryDocument, {
    item: {
      __typename: 'Item',
      id: ITEM.id,
      usualUnit: { __typename: 'Unit', id: JAR.id },
      householdPriceSummary: {
        lastPaid: null,
        usual: {
          medianPrice: usdPer(7.69, 'unit-kg'),
          unitPrice: usdPer(3.49),
        },
      },
      priceComparison: { rows: [] },
    },
  });

const shelfPrices = (server: EdgeServer, { similar = false } = {}) =>
  server.answers(StoreShelfPricesDocument, {
    item: {
      __typename: 'Item',
      id: ITEM.id,
      storePrices: [
        {
          store: { __typename: 'Store', id: 's-aldi', name: 'ALDI' },
          price: usdPer(1.99),
          isOnPromotion: false,
          isCurrent: true,
          normalizedPrice: null,
          aisle: null,
        },
      ],
      similarStorePrices: similar
        ? [
            {
              store: { __typename: 'Store', id: 's-kroger', name: 'Kroger' },
              product: {
                __typename: 'Item',
                id: 'item-kroger-pb',
                name: 'Kroger Creamy Peanut Butter',
              },
              price: usdPer(1.79),
            },
          ]
        : [],
    },
  });

interface Trip {
  lines?: readonly ShoppingListLineSeed[];
  server?: EdgeServer;
  tracksPrices?: boolean;
  pricesOn?: boolean;
  /** The store the list is for; unstated, it names none. */
  listStore?: { id: string; name: string };
  props?: Partial<SearchResultsProps>;
}

/** The scan's card in store mode, on the person's list in their home. */
function openStore({
  lines = [],
  server = shop(),
  tracksPrices = true,
  pricesOn = true,
  listStore,
  props = {},
}: Trip = {}) {
  const view = renderOnDevice(<SearchResults {...PROPS} {...props} />, {
    seed: [
      anAccount({ pricesOn }),
      aHome({ id: 'home-1' }),
      aShoppingList({
        id: 'list-1',
        currency: 'USD',
        tracksPrices,
        lines,
        store: listStore,
      }),
      theReference({ units: [JAR] }),
    ],
    link: server.link,
  });
  return { ...view, server };
}

/** The card a second scan of the product opens, over what the first left. */
const scanAgain = () => {
  screen.rerender(<SearchResults key="again" {...PROPS} />);
};

const press = async (label: string) => {
  await userEvent.setup().press(screen.getByRole('button', { name: label }));
};

const enterPrice = async (open = true) => {
  if (open) await press(t('barcode.addToCartWithPrice'));
  fireEvent.changeText(
    screen.getByTestId(shoppingListTestIDs.purchaseQuantityInput),
    '2',
  );
  fireEvent.changeText(
    screen.getByTestId(shoppingListTestIDs.purchasePriceInput),
    '7',
  );
};

const confirmPrice = async (open = true) => {
  await enterPrice(open);
  await press(t('labels.save'));
};

const ticksSent = (server: EdgeServer) =>
  server.requestsFor(UpdateShoppingListItemDocument).map(sentInput);

beforeEach(() => {
  jest.clearAllMocks();
  resetSessionScopedStores();
  useStore.setState({ isOnline: true, apiReachable: true });
});

describe('a scan in store mode', () => {
  it('offers the add for the list being shopped', () => {
    openStore();

    expect(screen.getByText(t('barcode.addToCart'))).toBeTruthy();
  });

  it('shows what the household usually pays, read for its home', async () => {
    const { server } = openStore({ server: priceMemory(shop()) });
    await server.answered(StorePriceMemoryDocument);

    expect(server.requestsFor(StorePriceMemoryDocument)).toEqual([
      { itemId: ITEM.id, homeId: 'home-1' },
    ]);
    expect(screen.getByText(t('barcode.price.usual'))).toBeTruthy();
  });

  it('shows the shelf price at each store, the one shopped tagged, and similar products beside it', async () => {
    startTrip('list-1', { id: 's-aldi', name: 'ALDI' });
    const { server } = openStore({
      listStore: { id: 's-ge', name: 'Giant Eagle' },
      server: shelfPrices(shop(), { similar: true }),
    });
    await server.answered(StoreShelfPricesDocument);

    expect(server.requestsFor(StoreShelfPricesDocument)).toEqual([
      { itemId: ITEM.id },
    ]);
    expect(screen.getByText(t('storeShelfPrices.title'))).toBeTruthy();
    expect(
      within(
        screen.getByTestId(catalogTestIDs.storeShelfPrice('s-aldi')),
      ).getByText(tCatalog('storeShelfPrices.shoppedStore')),
    ).toBeTruthy();
    expect(
      screen.getByText(tCatalog('storeShelfPrices.similarTitle')),
    ).toBeTruthy();
    expect(
      screen.getByTestId(catalogTestIDs.storeShelfSimilarPrice('s-kroger')),
    ).toBeTruthy();
  });

  it.each<[string, Trip]>([
    ['outside store mode', { props: { source: 'shoppingList' } }],
    ['with budget and prices off', { pricesOn: false }],
  ])('reads no prices %s', async (_name, trip) => {
    const { server } = openStore({
      ...trip,
      server: shelfPrices(priceMemory(shop())),
    });
    await act(async () => undefined);

    expect(server.requestsFor(StorePriceMemoryDocument)).toEqual([]);
    expect(server.requestsFor(StoreShelfPricesDocument)).toEqual([]);
    expect(screen.queryByText(t('barcode.price.usual'))).not.toBeOnTheScreen();
    expect(
      screen.queryByTestId(barcodeTestIDs.storeShelfPrices),
    ).not.toBeOnTheScreen();
    expect(
      screen.queryByText(t('barcode.addToCartWithPrice')),
    ).not.toBeOnTheScreen();
  });

  it('offers no priced add for a list that does not track prices', () => {
    openStore({ tracksPrices: false });

    expect(
      screen.queryByText(t('barcode.addToCartWithPrice')),
    ).not.toBeOnTheScreen();
    expect(screen.getByText(t('barcode.addToCart'))).toBeTruthy();
  });

  it('offers nothing to add for a product already in the cart', () => {
    openStore({ lines: [matchedLine({ bought: true })] });

    expect(screen.getByText(t('barcode.alreadyInCart'))).toBeDisabled();
    expect(
      screen.queryByText(t('barcode.addToCartWithPrice')),
    ).not.toBeOnTheScreen();
  });
});

describe('putting it in the cart', () => {
  it.each([
    ['ticks the matched line', true],
    ['ticks the matched line with budget and prices off', false],
  ])('%s, with no price', async (_name, pricesOn) => {
    const { server } = openStore({ lines: [matchedLine()], pricesOn });

    await press(t('barcode.addToCart'));
    await server.answered(UpdateShoppingListItemDocument);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);
    expect(ticksSent(server)).toEqual([
      expect.objectContaining({
        id: 'line-pb',
        purchaseTracking: expect.objectContaining({
          isPurchased: true,
          purchasedItem: { itemId: ITEM.id },
        }),
      }),
    ]);
    expect(onScanAnother).toHaveBeenCalledTimes(1);
    scanAgain();
    expect(screen.getByText(t('barcode.alreadyInCart'))).toBeDisabled();
  });

  it('adds an unlisted product and ticks the new line', async () => {
    const { server } = openStore();

    await press(t('barcode.addToCart'));
    await server.answered(AddItemToShoppingListDocument);
    await server.answered(UpdateShoppingListItemDocument);

    const [added] = server.requestsFor(AddItemToShoppingListDocument);
    const { items } = sentInput(added);
    const [line] = Array.isArray(items) ? items : [];
    expect(ticksSent(server)).toEqual([
      expect.objectContaining({
        id: isRecord(line) ? line.id : 'no line',
        purchaseTracking: expect.objectContaining({
          isPurchased: true,
          purchasedItem: { itemId: ITEM.id },
        }),
      }),
    ]);
    scanAgain();
    expect(screen.getByText(t('barcode.alreadyInCart'))).toBeDisabled();
  });

  it.each([
    [
      'names no amount for one with no preferred unit, the API’s to count',
      ITEM,
      undefined,
    ],
    [
      'names one of its preferred unit',
      { ...ITEM, preferredUnit: JAR },
      { value: 1, unit: { id: JAR.id } },
    ],
  ])('adds an unlisted product: %s', async (_, item, quantity) => {
    const { server } = openStore({ props: { item } });

    await press(t('barcode.addToCart'));
    await server.answered(AddItemToShoppingListDocument);

    const [added] = server.requestsFor(AddItemToShoppingListDocument);
    const { items } = sentInput(added);
    const [line] = Array.isArray(items) ? items : [];
    expect(isRecord(line) && line.quantity).toEqual(quantity);
  });

  // The API lands an add for a product the list holds on that line: the tick
  // goes to the line the server named, not the one the device minted.
  it('ticks the line the server folded the product into', async () => {
    const server = ticksLines(new EdgeServer()).answers(
      AddItemToShoppingListDocument,
      {
        addItemsToShoppingList: {
          __typename: 'AddItemsToShoppingListPayload',
          results: [
            {
              didSucceed: true,
              item: { __typename: 'ShoppingListItem', id: 'line-held' },
            },
          ],
        },
      },
    );
    openStore({ server });

    await press(t('barcode.addToCart'));
    await server.answered(AddItemToShoppingListDocument);
    await server.receives(UpdateShoppingListItemDocument);

    expect(ticksSent(server)).toEqual([
      expect.objectContaining({ id: 'line-held' }),
    ]);
  });

  // The whole add is refused, or the one line of it.
  it.each<[string, (server: EdgeServer) => EdgeServer]>([
    ['the add', refusesAdds],
    [
      'its line',
      server =>
        server.answers(AddItemToShoppingListDocument, {
          addItemsToShoppingList: {
            __typename: 'AddItemsToShoppingListPayload',
            results: [
              {
                didSucceed: false,
                item: null,
                failure: { code: 'FORBIDDEN', message: 'no' },
              },
            ],
          },
        }),
    ],
  ])(
    'says so when %s is refused, and ticks nothing',
    async (_name, refuses) => {
      const server = refuses(ticksLines(new EdgeServer()));
      openStore({ server });

      await press(t('barcode.addToCart'));
      await server.answered(AddItemToShoppingListDocument);

      expect(alertService.alert).toHaveBeenCalledWith(
        t('labels.error'),
        t('errors.addItemFailedRetry'),
      );
      expect(server.requestsFor(UpdateShoppingListItemDocument)).toEqual([]);
      expect(onScanAnother).not.toHaveBeenCalled();
    },
  );

  it('stays put when the tick is refused, the line still to buy', async () => {
    const server = refusesTicks(addsLines(new EdgeServer()));
    openStore({ lines: [matchedLine()], server });

    await press(t('barcode.addToCart'));
    await server.answered(UpdateShoppingListItemDocument);

    expect(onScanAnother).not.toHaveBeenCalled();
    expect(screen.getByText(t('barcode.addToCart'))).not.toBeDisabled();
    scanAgain();
    expect(screen.getByText(t('barcode.addToCart'))).not.toBeDisabled();
  });

  it('offers no priced add while an add is in flight', async () => {
    const server = shop().holds(AddItemToShoppingListDocument);
    openStore({ server });
    const priceAction = () =>
      screen.getByRole('button', { name: t('barcode.addToCartWithPrice') });
    expect(priceAction()).not.toBeDisabled();

    await press(t('barcode.addToCart'));
    await server.receives(AddItemToShoppingListDocument);
    expect(priceAction()).toBeDisabled();

    await server.release(AddItemToShoppingListDocument);
    await server.answered(UpdateShoppingListItemDocument);
    expect(ticksSent(server)).toHaveLength(1);
  });
});

describe('the price sheet', () => {
  it('records what it took where the trip is, and closes once the product is in the cart', async () => {
    startTrip('list-1', { id: 's-ge', name: 'Giant Eagle' });
    const { server } = openStore({
      lines: [matchedLine()],
      listStore: { id: 's-aldi', name: 'ALDI' },
    });

    await enterPrice();
    expect(
      screen.getByText(
        tShoppingList('shoppingListScreens.boughtAt', {
          store: 'Giant Eagle',
        }),
      ),
    ).toBeTruthy();
    await press(t('labels.save'));
    await server.answered(UpdateShoppingListItemDocument);

    expect(ticksSent(server)).toEqual([
      expect.objectContaining({
        purchaseTracking: expect.objectContaining({
          purchasedQuantity: { value: 2, unit: { id: JAR.id } },
          unitPrice: {
            money: { amount: '3.5', currencyCode: 'USD' },
            per: { value: 1, unit: { id: JAR.id } },
          },
          storeId: 's-ge',
        }),
      }),
    ]);
    expect(onScanAnother).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByTestId(shoppingListTestIDs.purchasePriceInput),
    ).not.toBeOnTheScreen();
  });

  it('prices an unlisted product in its own unit, with no estimate', async () => {
    const { server } = openStore();

    await press(t('barcode.addToCartWithPrice'));
    expect(
      screen.getByTestId(shoppingListTestIDs.purchasePriceInput).props
        .placeholder,
    ).toBe(
      localizeNumericHint(
        tShoppingList('purchaseAmountSheet.pricePlaceholder'),
      ),
    );
    await confirmPrice(false);
    await server.answered(AddItemToShoppingListDocument);
    await server.answered(UpdateShoppingListItemDocument);

    expect(ticksSent(server)).toEqual([
      expect.objectContaining({
        purchaseTracking: expect.objectContaining({
          purchasedQuantity: { value: 2, unit: { id: JAR.id } },
          unitPrice: {
            money: { amount: '3.5', currencyCode: 'USD' },
            per: { value: 1, unit: { id: JAR.id } },
          },
        }),
      }),
    ]);
  });

  it("compares a price in the sheet's unit, and offers no comparison without one", async () => {
    const server = priceMemory(shop()).holds(HouseholdUsualUnitPriceDocument);
    const { unmount } = openStore({ lines: [matchedLine()], server });
    await server.answered(StorePriceMemoryDocument);
    await enterPrice();

    expect(
      screen.getByTestId(shoppingListTestIDs.purchasePriceNote),
    ).toBeTruthy();
    expect(server.requestsFor(HouseholdUsualUnitPriceDocument)).toEqual([]);
    unmount();

    openStore({ lines: [matchedLine({ withUnit: false })] });
    await enterPrice();
    expect(
      screen.queryByTestId(shoppingListTestIDs.purchasePriceNote),
    ).not.toBeOnTheScreen();
  });

  it('stays open when the tick is refused', async () => {
    const server = refusesTicks(addsLines(new EdgeServer()));
    openStore({ lines: [matchedLine()], server });

    await confirmPrice();
    await server.answered(UpdateShoppingListItemDocument);

    expect(
      screen.getByTestId(shoppingListTestIDs.purchasePriceInput),
    ).toBeOnTheScreen();
    expect(onScanAnother).not.toHaveBeenCalled();
  });

  it('stays open, and says so, when the product cannot be added', async () => {
    const server = refusesAdds(ticksLines(new EdgeServer()));
    openStore({ server });

    await confirmPrice();
    await server.answered(AddItemToShoppingListDocument);

    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      t('errors.addItemFailedRetry'),
    );
    expect(
      screen.getByTestId(shoppingListTestIDs.purchasePriceInput),
    ).toBeOnTheScreen();
    expect(server.requestsFor(UpdateShoppingListItemDocument)).toEqual([]);
  });
});
