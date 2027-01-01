import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { theReference } from '#/test-utils/builders/reference';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { seedDevice } from '#/test-utils/builders/seed';
import { inLanguage } from '#/test-utils/inLanguage';
import {
  EdgeServer,
  renderScreenOnDevice,
  standIn,
  standInText,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import {
  aListLine,
  aShoppingList,
  type ShoppingListLineSeed,
  type ShoppingListSeed,
} from '#/test-utils/builders/shoppingList';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { kitTestIDs } from '#components/testIDs';
import { shoppingListDetailScreens } from '../registration';
import { StoreShelfPricesDocument } from '#features/catalog/hooks/useStoreShelfPrices.generated';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { translateIn } from '#i18n';
import {
  AddedContext,
  ErrorCode,
  ItemImageStatus,
  ListStatus,
  Priority,
} from '#graphql/generated/schemaTypes';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { CorrectPurchasedItemsStoreDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { SearchStoresDocument } from '#operations/store/store.generated';

const t = translateIn('shoppingList');
const tCatalog = translateIn('catalog');

const ME = 'u1';
const MYSELF = { id: ME, name: 'Test User' };
const usd = (amount: number) => ({ amount, currencyCode: 'USD' });

/** Two loaves of bread to buy at Costco, typed in by me, naming no catalog item. */
const bread = (line: Omit<ShoppingListLineSeed, 'id'> = {}) =>
  aListLine({
    id: 'si1',
    name: 'Bread',
    quantity: 2,
    unitName: 'loaves',
    category: 'Bakery',
    priority: Priority.High,
    notes: 'Get whole wheat',
    estimate: usd(4.59),
    store: { id: 'store-1', name: 'Costco' },
    addedBy: { id: ME, name: 'Test User' },
    addedFrom: AddedContext.Manual,
    catalogItem: null,
    ...line,
  });

beforeEach(() => {
  jest.clearAllMocks();
});

describe('ShoppingListItemDetail', () => {
  /** The detail of line si1 of list sl1, on a device holding `seed`. */
  const renderDetail = (
    options: NonNullable<Parameters<typeof renderScreenOnDevice>[2]>,
  ) =>
    renderScreenOnDevice(
      shoppingListDetailScreens.ItemDetail,
      { name: 'ItemDetail', params: { listId: 'sl1', itemId: 'si1' } },
      {
        screens: { EditItem: standIn, PurchaseHistory: standIn },
        ...options,
      },
    );

  interface DetailOptions {
    server?: EdgeServer;
    pricesOn?: boolean;
    imagesOn?: boolean;
    /** The list's own fields, such as its store and who may do what. */
    list?: Partial<ShoppingListSeed>;
  }

  /**
   * The detail, open on `line` in a list the feed read in full, signed in as
   * me with prices on unless said.
   */
  function openDetail(
    line: ShoppingListLineSeed,
    {
      server = new EdgeServer(),
      pricesOn = true,
      imagesOn = true,
      list,
    }: DetailOptions = {},
  ) {
    renderDetail({
      seed: [
        anAccount({
          id: ME,
          pricesOn,
          settings: { isShoppingListItemImagesEnabled: imagesOn },
        }),
        // The units shelf prices name, as the device's reference data holds them.
        theReference({
          units: [
            { id: 'u-lb', symbol: 'lb' },
            { id: 'u-gal', symbol: 'gal' },
          ],
        }),
        aShoppingList({ id: 'sl1', lines: [line], ...list }),
      ],
      link: server.link,
    });
    return server;
  }

  /** The detail before any list is held: the feed has not read it yet. */
  const openBeforeTheList = () =>
    renderDetail({ seed: [anAccount({ id: ME })] });

  it('opens the line’s edit, and tells whoever may not edit the list’s items, or must restore it first', () => {
    const sharedWithMe = (canEditItems: boolean) => ({
      owner: undefined,
      collaborators: [
        { personId: ME, canMarkPurchased: true, canEdit: true, canEditItems },
      ],
    });
    const edit = () =>
      screen.getByTestId(shoppingListTestIDs.itemDetailEditButton);
    openDetail(bread(), { list: sharedWithMe(false) });
    expect(edit()).toBeDisabled();
    fireEvent.press(edit());
    expect(toastService.info).toHaveBeenCalledWith(
      t('shoppingListScreen.noEditPermission'),
    );

    const allowed = (status: ListStatus) =>
      act(() =>
        seedDevice(
          aShoppingList({
            id: 'sl1',
            lines: [bread()],
            status,
            ...sharedWithMe(true),
          }),
        ),
      );
    allowed(ListStatus.Completed);
    expect(edit()).toBeDisabled();
    fireEvent.press(edit());
    expect(toastService.info).toHaveBeenLastCalledWith(
      t('shoppingListScreen.restoreToChange'),
    );

    allowed(ListStatus.Active);
    fireEvent.press(edit());

    expect(
      screen.getByText(
        standInText('EditItem', { listId: 'sl1', itemId: 'si1' }),
      ),
    ).toBeVisible();
  });

  it('opens its purchase history', () => {
    openDetail(
      bread({ history: { count: 3, lastOn: '2024-05-20T00:00:00Z' } }),
    );

    fireEvent.press(screen.getByText(t('labels.viewDetails')));

    expect(
      screen.getByText(
        standInText('PurchaseHistory', { itemId: 'si1', itemName: 'Bread' }),
      ),
    ).toBeVisible();
  });

  it('has no purchase history without an account, which the server counts', () => {
    openDetail(bread());
    expect(screen.getByText(t('labels.purchaseHistory'))).toBeVisible();

    act(() => seedDevice(aDeviceProfile({ id: ME })));

    expect(screen.queryByText(t('labels.purchaseHistory'))).toBeNull();
    expect(
      screen.getByText(t('shoppingListScreens.additionalDetails')),
    ).toBeVisible();
  });

  it.each([
    ['its own label', { unitName: 'jugs' }, '2 jugs'],
    ['its unit’s symbol, for a line with no label', {}, '2 gal'],
  ])('shows the amount with %s', (_what, label, amount) => {
    openDetail(
      aListLine({
        id: 'si1',
        name: 'Milk',
        quantity: 2,
        unit: 'gal',
        ...label,
      }),
    );

    expect(screen.getByText(amount)).toBeVisible();
  });

  it('does not call a line still to buy purchased', () => {
    openDetail(bread());

    expect(screen.queryByText(t('labels.purchased'))).toBeNull();
  });

  it('names no editor who only added it, and no update to an untouched line', () => {
    openDetail(bread({ editedBy: { id: ME, name: 'Test User' } }));

    expect(screen.getByText(t('shoppingListScreens.addedBy'))).toBeTruthy();
    expect(
      screen.queryByText(t('shoppingListScreens.lastEditedBy')),
    ).toBeNull();
    expect(screen.queryByText(t('shoppingListScreens.lastUpdated'))).toBeNull();
  });

  // A concept's typical values make no claim about the product's own.
  it('titles a concept’s typical nutrition as typical, in the app’s language, not as the product’s', async () => {
    openDetail(
      bread({
        itemId: 'i1',
        catalogItem: {
          nutrition: {
            calories: 250,
            protein: 9,
            typicalOf: 'bread',
            typicalNames: { es: 'pan' },
          },
        },
      }),
    );

    expect(
      screen.getByText(t('labels.typicalFor', { concept: 'bread' })),
    ).toBeTruthy();
    expect(screen.queryByText(t('dietary.nutritionGoals'))).toBeNull();
    await inLanguage('es', () => {
      expect(
        screen.getByText(t('labels.typicalFor', { concept: 'pan' })),
      ).toBeTruthy();
    });
  });

  it('renders the item name', () => {
    openDetail(bread());
    expect(screen.getAllByText('Bread')[0]).toBeTruthy();
  });

  it('shows category', () => {
    openDetail(bread());
    expect(screen.getByText('Bakery')).toBeTruthy();
  });

  it('shows priority as a label, not the raw integer', () => {
    openDetail(bread());
    expect(screen.getByText('High')).toBeTruthy();
    expect(screen.queryByText('2')).toBeNull();
  });

  it('shows the brand and package size', () => {
    openDetail(
      bread({
        brand: { id: 'brand-1', name: 'Oatly' },
        packageSize: { weight: 500, unit: 'g' },
      }),
    );
    expect(screen.getByText('Oatly')).toBeTruthy();
    expect(screen.getByText('500 g')).toBeTruthy();
  });

  it('shows the estimated price', () => {
    openDetail(bread());
    expect(screen.getByText('$4.59')).toBeTruthy();
  });

  it('shows no estimate or amount paid with prices turned off', () => {
    openDetail(
      bread({
        purchase: { quantity: 2, price: usd(3.5), on: '2026-08-19T00:00:00Z' },
      }),
      { pricesOn: false },
    );
    expect(screen.getByText('Costco')).toBeTruthy();
    expect(screen.queryByText('$4.59')).toBeNull();
    expect(screen.queryByText('Total paid')).toBeNull();
    expect(screen.queryByText('$7.00')).toBeNull();
  });

  describe('prices at stores', () => {
    type ShelfAnswer = AnswerOf<typeof StoreShelfPricesDocument>;
    // A catalog item stores may have priced, with no photo of its own.
    const onTheShelf = bread({ itemId: 'cat-1', catalogItem: {} });
    /** `amount` US dollars for one of the unit `unitId` names, as the API states a price. */
    const usdPer = (amount: number, unitId: string) => ({
      money: { amount: String(amount), currencyCode: 'USD' },
      per: { value: 1, unitId, unit: { id: unitId } },
    });
    const priceAt = (id: string, name: string, amount: number) => ({
      store: { id, name },
      price: usdPer(amount, 'u-lb'),
      regularPrice: usdPer(amount, 'u-lb'),
      isOnPromotion: false,
      typicalPrice: usdPer(amount, 'u-lb'),
      lowestPrice: usdPer(amount, 'u-lb'),
      coveredDays: 90,
      normalizedPrice: null,
      isCurrent: true,
      confirmedAt: '2026-10-26T12:00:00.000Z',
      aisle: null,
    });
    const shelf = (
      storePrices: ReturnType<typeof priceAt>[],
      similarStorePrices: NonNullable<
        ShelfAnswer['item']
      >['similarStorePrices'] = [],
    ) =>
      new EdgeServer()
        // The account's flags, which the screen reads as it opens.
        .answers(MyFeatureFlagsDocument, { me: { id: ME, featureFlags: [] } })
        .answers(StoreShelfPricesDocument, {
          item: { id: 'cat-1', storePrices, similarStorePrices },
        });
    const pricesShown = async (server: EdgeServer) => {
      await server.requested(StoreShelfPricesDocument);
      await server.answered(StoreShelfPricesDocument);
    };

    it("lists each store's shelf price under its heading, tagging the list's store", async () => {
      const server = openDetail(onTheShelf, {
        server: shelf([
          priceAt('s-aldi', 'ALDI', 1.99),
          priceAt('s-ge', 'Giant Eagle', 2.49),
        ]),
        list: { store: { id: 's-ge', name: 'Giant Eagle' } },
      });
      await pricesShown(server);
      expect(screen.getByText(t('storeShelfPrices.title'))).toBeTruthy();
      expect(
        screen.getByTestId(catalogTestIDs.storeShelfPrice('s-aldi')),
      ).toBeTruthy();
      expect(
        within(
          screen.getByTestId(catalogTestIDs.storeShelfPrice('s-ge')),
        ).getByText(tCatalog('storeShelfPrices.listStore')),
      ).toBeTruthy();
      expect(server.requestsFor(StoreShelfPricesDocument)).toEqual([
        { itemId: 'cat-1' },
      ]);
    });

    // A store that lacks the product still shows, as another product of its kind.
    it('lists similar products under the stores, even with no store pricing the item', async () => {
      const server = openDetail(onTheShelf, {
        server: shelf(
          [],
          [
            {
              store: { id: 's-kroger', name: 'Kroger' },
              product: { id: 'cat-2', name: 'Kroger Whole Milk' },
              price: usdPer(3.29, 'u-gal'),
              packageSize: null,
              normalizedPrice: usdPer(0.87, 'u-l'),
            },
          ],
        ),
      });
      await pricesShown(server);
      expect(
        screen.getByText(tCatalog('storeShelfPrices.similarTitle')),
      ).toBeTruthy();
      expect(screen.getByText('Kroger Whole Milk')).toBeTruthy();
      expect(
        screen.getByTestId(catalogTestIDs.storeShelfSimilarPrice('s-kroger')),
      ).toBeTruthy();
    });

    it('shows and asks for none with prices turned off', async () => {
      const server = openDetail(onTheShelf, {
        server: shelf([priceAt('s-aldi', 'ALDI', 1.99)]),
        pricesOn: false,
      });
      // The screen's first read answered: had it wanted prices, it would have asked.
      await server.answered(MyFeatureFlagsDocument);
      expect(screen.getByText('Costco')).toBeTruthy();
      expect(screen.queryByText(t('storeShelfPrices.title'))).toBeNull();
      expect(server.requestsFor(StoreShelfPricesDocument)).toEqual([]);
    });

    it('shows no section for an item no store has priced', async () => {
      const server = openDetail(onTheShelf, {
        server: shelf([]),
      });
      await pricesShown(server);
      expect(server.requestsFor(StoreShelfPricesDocument)).toHaveLength(1);
      expect(screen.getByText('Costco')).toBeTruthy();
      expect(screen.queryByText(t('storeShelfPrices.title'))).toBeNull();
    });
  });

  it('shows the preferred store', () => {
    openDetail(bread());
    expect(screen.getByText('Costco')).toBeTruthy();
  });

  it('names who purchased the item from their profile', () => {
    openDetail(
      bread({
        purchase: {
          quantity: 2,
          price: usd(3.5),
          on: '2026-08-19T00:00:00Z',
          by: { id: 'u2', profileName: 'Sam' },
        },
      }),
    );
    expect(screen.getByText('Purchased by')).toBeTruthy();
    expect(screen.getByText('Sam')).toBeTruthy();
  });

  // A profile without a display name, or one kept private, still names the
  // purchaser to someone sharing the list.
  it('names the purchaser by the name the shared list gives them', () => {
    openDetail(
      bread({
        purchase: {
          quantity: 1,
          on: '2026-10-16T00:00:00Z',
          by: { id: 'u3', name: 'John' },
        },
      }),
    );
    expect(screen.getByText('Purchased by')).toBeTruthy();
    expect(screen.getByText('John')).toBeTruthy();
    expect(screen.queryByText('Someone')).toBeNull();
  });

  it('shows the total paid, with the per-unit price beneath it', () => {
    openDetail(
      bread({
        purchase: { quantity: 2, price: usd(3.5), on: '2026-08-19T00:00:00Z' },
      }),
    );
    expect(screen.getByText('Total paid')).toBeTruthy();
    // The API stores 3.50 PER UNIT; the shopper paid 7.00 for the two.
    expect(screen.getByText('$7.00')).toBeTruthy();
    expect(screen.getByText('$3.50 per loaves')).toBeTruthy();
    // Purchased amount and requested quantity are separate rows, both "2 loaves".
    expect(screen.getAllByText('2 loaves')).toHaveLength(2);
  });

  it('omits the per-unit line when one unit was bought', () => {
    openDetail(
      bread({
        purchase: { quantity: 1, price: usd(3.5), on: '2026-08-19T00:00:00Z' },
      }),
    );
    expect(screen.getByText('Total paid')).toBeTruthy();
    expect(screen.getByText('$3.50')).toBeTruthy();
    expect(screen.queryByText('$3.50 per loaves')).toBeNull();
  });

  it('omits the purchaser row when the item is not purchased', () => {
    openDetail(bread());
    expect(screen.getAllByText('Bread')[0]).toBeTruthy();
    expect(screen.queryByText('Purchased by')).toBeNull();
  });

  describe('the store it was bought at', () => {
    const ALDI = { id: 'store-a', name: 'ALDI' };
    const GIANT_EAGLE = { id: 'store-g', name: 'Giant Eagle' };
    const SAM = { id: 'u2', name: 'Sam' };
    const MINE: Partial<ShoppingListSeed> = { owner: MYSELF };
    /** A list of someone else's, where I may tick lines and nothing more. */
    const TICK_ONLY: Partial<ShoppingListSeed> = {
      owner: undefined,
      collaborators: [{ personId: ME, canMarkPurchased: true }],
    };

    const boughtBy = (by: { id: string; name: string }, at?: typeof ALDI) =>
      bread({ purchase: { quantity: 2, price: usd(3.5), by, at } });

    const named = (store: string) =>
      screen.queryByText(tCatalog('storePicker.boughtAt', { store }));

    const findingGiantEagle = () =>
      new EdgeServer().answers(SearchStoresDocument, {
        storesConnection: { edges: [{ node: GIANT_EAGLE }], totalCount: 1 },
      });

    /** The server's answer to the change: taken, or refused for the line. */
    const answers = (
      refused?: ErrorCode,
    ): AnswerOf<typeof CorrectPurchasedItemsStoreDocument> => ({
      correctPurchasedItemsStore: {
        __typename: 'CorrectPurchasedItemsStorePayload',
        converged: false,
        results: [
          {
            shoppingListItemId: 'si1',
            didSucceed: !refused,
            failure: refused
              ? { code: refused, message: 'A receipt backs this purchase' }
              : null,
          },
        ],
        shoppingList: { id: 'sl1' },
      },
    });

    async function changeToGiantEagle(server: EdgeServer) {
      fireEvent.press(screen.getByTestId(shoppingListTestIDs.itemDetailStore));
      fireEvent.changeText(
        screen.getByTestId(shoppingListTestIDs.itemDetailStoreField),
        'Gia',
      );
      await server.answered(SearchStoresDocument);
      fireEvent.press(screen.getByText(GIANT_EAGLE.name));
    }

    it.each([
      ['another’s, by whoever may edit the list', boughtBy(SAM, ALDI), MINE],
      [
        'one’s own, by someone who may only tick',
        boughtBy(MYSELF, ALDI),
        TICK_ONLY,
      ],
    ])('is corrected on a tick that is %s', async (_, line, list) => {
      const server = openDetail(line, {
        server: findingGiantEagle().answers(
          CorrectPurchasedItemsStoreDocument,
          answers(),
        ),
        list,
      });
      expect(named('ALDI')).toBeTruthy();

      await changeToGiantEagle(server);
      await server.answered(CorrectPurchasedItemsStoreDocument);

      expect(named('Giant Eagle')).toBeTruthy();
      expect(server.requestsFor(CorrectPurchasedItemsStoreDocument)).toEqual([
        {
          input: {
            shoppingListId: 'sl1',
            ids: ['si1'],
            storeId: GIANT_EAGLE.id,
          },
        },
      ]);
      // What was paid stays as it was.
      expect(screen.getByText('$7.00')).toBeTruthy();
    });

    it.each([
      ['another’s tick, for someone who may only tick', {}, TICK_ONLY],
      [
        'a line already in the pantry',
        { stockedAt: '2026-12-01T10:00:00.000Z' },
        MINE,
      ],
    ])('is only shown on %s', (_, stocked, list) => {
      openDetail(
        bread({ purchase: { quantity: 2, by: SAM, at: ALDI }, ...stocked }),
        { list },
      );

      expect(named('ALDI')).toBeTruthy();
      expect(screen.queryByRole('button', { name: /ALDI/ })).toBeNull();
    });

    it('shows its earlier store again when the change is refused, saying so', async () => {
      const server = openDetail(boughtBy(SAM, ALDI), {
        server: findingGiantEagle().answers(
          CorrectPurchasedItemsStoreDocument,
          answers(ErrorCode.ValidationFailed),
        ),
        list: MINE,
      });

      await changeToGiantEagle(server);
      await server.answered(CorrectPurchasedItemsStoreDocument);

      expect(named('ALDI')).toBeTruthy();
      expect(named('Giant Eagle')).toBeNull();
      expect(alertService.alert).toHaveBeenCalledWith(
        expect.any(String),
        t('shoppingListScreens.storeNotCorrected'),
      );
    });

    it('shows a change at once, before the server has it', async () => {
      const server = openDetail(boughtBy(SAM, ALDI), {
        server: findingGiantEagle().holds(CorrectPurchasedItemsStoreDocument),
        list: MINE,
      });

      await changeToGiantEagle(server);

      expect(named('Giant Eagle')).toBeTruthy();
    });

    it.each([
      ['offers to add one with prices on', true],
      ['says nothing with prices off', false],
    ])('of a line with none, %s', (_, pricesOn) => {
      openDetail(boughtBy(SAM), { pricesOn, list: MINE });

      expect(
        screen.queryByText(tCatalog('storePicker.addBoughtAt')) !== null,
      ).toBe(pricesOn);
    });
  });

  it('shows notes', () => {
    openDetail(bread());
    expect(screen.getByText('Get whole wheat')).toBeTruthy();
  });

  it('shows purchase history panel', () => {
    openDetail(bread());
    expect(screen.getByText('Purchase history')).toBeTruthy();
  });

  it("dates the most recent purchase by a receipt's printed day, where one is recorded", () => {
    openDetail(
      bread({ history: { count: 1, lastOn: '2026-10-17T00:00:00Z' } }),
    );
    expect(screen.getByText('Oct 17, 2026')).toBeTruthy();

    openDetail(bread({ history: { count: 1 } }));
    expect(
      screen.getByText(t('shoppingListScreens.timesPurchased')),
    ).toBeTruthy();
    expect(
      screen.queryByText(t('shoppingListScreens.mostRecentPurchase')),
    ).toBeNull();
  });

  it('shows the loading state while the list is still on its way', () => {
    openBeforeTheList();
    expect(screen.getByTestId(kitTestIDs.stateLoading)).toBeTruthy();
  });

  it('shows added-by info', () => {
    openDetail(bread());
    expect(screen.getByText('Added by')).toBeTruthy();
    expect(screen.getByText('Test User')).toBeTruthy();
  });

  it('names who last edited the line by the name the list shares', () => {
    openDetail(bread({ editedBy: { id: 'u2', name: 'Sam' } }));
    expect(screen.getByText('Last edited by')).toBeTruthy();
    expect(screen.getByText('Sam')).toBeTruthy();
  });

  describe('where the line was added from', () => {
    const openFrom = (addedFrom: AddedContext, fromMealPlan = false) =>
      openDetail(bread({ addedFrom, fromMealPlan }));

    it('names a low-stock line', () => {
      openFrom(AddedContext.LowStock);
      expect(screen.getByText('Added from')).toBeTruthy();
      expect(screen.getByText('A low-stock item')).toBeTruthy();
    });

    it('names a line added from a recipe', () => {
      openFrom(AddedContext.FromRecipe);
      expect(screen.getByText('Added from')).toBeTruthy();
      expect(screen.getByText('A recipe')).toBeTruthy();
    });

    it('says nothing for a line someone typed in', () => {
      openFrom(AddedContext.Manual);
      expect(screen.getByText('Added by')).toBeTruthy();
      expect(screen.queryByText('Added from')).toBeNull();
      expect(screen.queryByText('From meal plan')).toBeNull();
    });

    // A meal-plan line keeps its own row; a second one naming the same origin
    // would say it twice.
    it('leaves a meal-plan line to its own row', () => {
      openFrom(AddedContext.FromMealPlan, true);
      expect(screen.getByText('From meal plan')).toBeTruthy();
      expect(screen.queryByText('Added from')).toBeNull();
    });
  });

  it('renders the hero image when one resolves and images are enabled', () => {
    openDetail(
      bread({
        itemId: 'i1',
        catalogItem: { photo: 'https://cdn.example.com/bread.jpg' },
      }),
    );
    expect(screen.getByTestId('shopping-item-hero-image')).toBeTruthy();
  });

  // The household overrides the item photo on its own entries.
  it("leads the hero with the household's own photo", () => {
    openDetail(
      bread({ photo: { url: 'https://signed.example.com/our-bread.jpg' } }),
    );
    expect(
      screen.getByLabelText(tCatalog('itemPhotos.householdPhoto')),
    ).toHaveProp('source', {
      uri: 'https://signed.example.com/our-bread.jpg',
    });
  });

  it('omits the hero when the user has disabled images', () => {
    openDetail(
      bread({
        itemId: 'i1',
        catalogItem: { photo: 'https://cdn.example.com/bread.jpg' },
      }),
      { imagesOn: false },
    );
    expect(screen.getAllByText('Bread')[0]).toBeTruthy();
    expect(screen.queryByTestId('shopping-item-hero-image')).toBeNull();
  });

  it('omits the hero when no image is available', () => {
    openDetail(bread());
    expect(screen.getAllByText('Bread')[0]).toBeTruthy();
    expect(screen.queryByTestId('shopping-item-hero-image')).toBeNull();
  });

  it('collapses the hero when its image fails to load', () => {
    openDetail(
      bread({
        itemId: 'i1',
        catalogItem: { photo: 'https://cdn.example.com/broken.jpg' },
      }),
    );
    expect(screen.getAllByText('Bread')[0]).toBeTruthy();
    // A photo that cannot load drops the hero, not a broken placeholder. The
    // native load is the boundary: its view reports the failure.
    fireEvent(
      screen.getByTestId(shoppingListTestIDs.itemDetailHeroImage),
      'failure',
      { nativeEvent: { error: 'Not found' } },
    );
    expect(screen.queryByTestId('shopping-item-hero-image')).toBeNull();
  });

  it("offers to report a public catalog item's photo", () => {
    openDetail(
      bread({
        itemId: 'i1',
        catalogItem: { photo: 'https://cdn.test/bread.jpg', suggestable: true },
      }),
    );
    expect(
      screen.getByTestId('shopping-item-report-photo-button'),
    ).toBeTruthy();
  });

  // The hero photo carries no label: the flag says the user's upload awaits
  // review, and explains rather than reporting it.
  it("marks the flag over the user's photo awaiting review", () => {
    openDetail(
      bread({
        itemId: 'i1',
        catalogItem: {
          photo: 'https://cdn.test/bread.jpg',
          suggestable: true,
          sentPhotos: [
            {
              id: 'mine',
              url: 'https://cdn.test/mine.jpg',
              status: ItemImageStatus.Pending,
            },
          ],
        },
      }),
    );
    const flag = screen.getByLabelText(
      tCatalog('itemPhotos.pendingReviewAction'),
    );

    fireEvent.press(flag);

    expect(toastService.info).toHaveBeenCalledWith(
      tCatalog('itemPhotos.pendingReviewBody'),
    );
  });

  it('offers no photo report on a line with no catalog item', () => {
    openDetail(bread());
    expect(screen.getAllByText('Bread')[0]).toBeTruthy();
    expect(
      screen.queryByTestId('shopping-item-report-photo-button'),
    ).toBeNull();
  });

  it('says a line of a list the account no longer reaches is not found', () => {
    renderDetail({
      seed: [anAccount({ id: ME }), aShoppingList({ id: 'sl2' })],
    });
    expect(screen.getByText('Item not found')).toBeTruthy();
  });

  it('says a line its list, read in full, lacks is not found', () => {
    renderDetail({
      seed: [anAccount({ id: ME }), aShoppingList({ id: 'sl1' })],
    });
    expect(screen.getByText('Item not found')).toBeTruthy();
  });
});
