import { Linking, TextInput } from 'react-native';
import type { OperationVariables } from '@apollo/client';
import type { DocumentNode } from 'graphql';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import { theReference } from '#/test-utils/builders/reference';
import { aHome } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderScreenOnDevice,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import {
  aStore,
  aUsualStore,
  usualStoreAnswer,
} from '#/test-utils/builders/store';
import { requirePlatform } from '#platform/install';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { isRecord } from '#utils/isRecord';
import { SearchStoresDocument } from '#operations/store/store.generated';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { CreateStoreDocument } from '#features/catalog/hooks/useCreateStore.generated';
import { CreateStoreFromPlaceDocument } from '#features/catalog/hooks/useCreateStoreFromPlace.generated';
import { StorePlacesDocument } from '#features/catalog/hooks/useStoreSearch.generated';
import {
  AddUsualStoreDocument,
  RemoveUsualStoreDocument,
} from '#features/catalog/hooks/useUsualStoreWrites.generated';
import { useStorePickerStore } from '#features/catalog/store/storePickerStore';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { catalogScreens } from '../registration';

const t = translateIn('catalog');

const banksville = {
  id: 's-ge-b',
  name: 'Giant Eagle Banksville',
  address: '1 Banksville Rd',
  storeNumber: null,
  chain: { id: 'chain-ge', name: 'Giant Eagle' },
};

const CREDIT = '© OpenStreetMap contributors';
const saveALot = {
  placeId: 'osm:node/7',
  store: null,
  name: 'Save-A-Lot',
  address: 'Stoner Way',
  distanceKm: 1.8,
  credit: CREDIT,
};

/** The household's stores, which the picker was opened from. */
const usualStores = () =>
  screen.getByText(standInText('UsualStores', { homeId: 'home-1' }));

interface Visit {
  several?: boolean;
  pricesOn?: boolean;
  /** What the device holds beside the household, which shops at Banksville. */
  seed?: Seed[];
}

const renderPicker = (
  server = new EdgeServer(),
  { several = false, pricesOn = false, seed = [] }: Visit = {},
) => {
  // Every screen that reads a flag asks for the person's server flags.
  server.answers(MyFeatureFlagsDocument, {
    me: { id: 'user-1', featureFlags: [] },
  });
  renderScreenOnDevice(
    catalogScreens.StorePicker,
    { name: 'StorePicker', params: { homeId: 'home-1', several } },
    {
      from: { name: 'UsualStores', params: { homeId: 'home-1' } },
      seed: [
        anAccount({ id: 'user-1', pricesOn }),
        aHome({ id: 'home-1' }),
        aUsualStore({
          store: banksville,
          addedVia: 'RECEIPT',
          lastUsedAt: '2026-10-20T12:00:00.000Z',
        }),
        ...seed,
      ],
      link: server.link,
    },
  );
  return server;
};

/** A store on file the search near a place lists. */
const heldAt = (store: { id: string; name: string }, distanceKm = 1) => ({
  placeId: null,
  name: store.name,
  address: null,
  credit: null,
  distanceKm,
  store,
});

const storeIdOf = ({ input }: OperationVariables) =>
  isRecord(input) && isRecord(input.target) ? String(input.target.storeId) : '';

/** The new store's id, as the device minted it for its create. */
const mintedIdOf = (server: EdgeServer) => {
  const [create] = server.requestsFor(CreateStoreDocument);
  return isRecord(create?.input) ? String(create.input.id) : '';
};

/**
 * The household's list as the API keeps it, Banksville first: each add or
 * removal answers it whole.
 */
const householdApi = (server: EdgeServer, names: Map<string, string>) => {
  let held = [banksville.id];
  const entry = (id: string) =>
    usualStoreAnswer({ store: { id, name: names.get(id) ?? id } });
  return server
    .answersFrom(AddUsualStoreDocument, variables => {
      held = [...held, storeIdOf(variables)];
      return {
        addUsualStore: {
          __typename: 'AddUsualStorePayload',
          usualStores: held.map(entry),
        },
      };
    })
    .answersFrom(RemoveUsualStoreDocument, variables => {
      held = held.filter(id => id !== storeIdOf(variables));
      return {
        removeUsualStore: {
          __typename: 'RemoveUsualStorePayload',
          usualStores: held.map(id => ({
            id: usualStoreAnswer({ store: { id } }).id,
          })),
        },
      };
    });
};

const createsFromPlace = (server: EdgeServer) =>
  server.answers(CreateStoreFromPlaceDocument, {
    createStoreFromPlace: {
      __typename: 'CreateStorePayload',
      outcome: 'CREATED',
      store: { id: 's-sal', name: 'Save-A-Lot' },
    },
  });

const createsByName = (server: EdgeServer) =>
  server.answersFrom(CreateStoreDocument, ({ input }) => ({
    createStore: {
      __typename: 'CreateStorePayload',
      outcome: 'CREATED',
      store: {
        id: isRecord(input) ? String(input.id) : '',
        name: isRecord(input) ? String(input.name) : '',
      },
    },
  }));

const typeZip = (zip: string) => {
  fireEvent.changeText(screen.getByTestId(catalogTestIDs.storePickerZip), zip);
};

/** Types a store's name, and waits for its debounced search to answer. */
async function searchFor(
  server: EdgeServer,
  text: string,
  document: DocumentNode = SearchStoresDocument,
  nth = 1,
) {
  fireEvent.changeText(
    screen.getByPlaceholderText('Search by store name or address'),
    text,
  );
  await server.requested(document, nth);
  await server.answered(document, nth);
}

const rowOf = (key: string) =>
  screen.getByTestId(catalogTestIDs.storePickerRow(key));
/** A row that offers no tap: held, or its write still settling. */
const offersNoTap = (row: ReturnType<typeof rowOf>) =>
  within(row).queryByRole('button') === null;

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  jest.restoreAllMocks();
  useStore.setState({ isOnline: true, apiReachable: null });
  useStorePickerStore.setState({ lastZip: null });
});

describe('StorePickerScreen', () => {
  describe('a place the search found', () => {
    const listsSaveALot = (server = new EdgeServer()) =>
      server.answers(StorePlacesDocument, { storePlaces: [saveALot] });

    it('names OpenStreetMap beside the list, and opens its data licence', async () => {
      const openURL = jest
        .spyOn(Linking, 'openURL')
        .mockResolvedValue(undefined);
      const server = renderPicker(listsSaveALot());

      typeZip('15221');
      await server.answered(StorePlacesDocument);

      expect(screen.getByText('Save-A-Lot')).toBeTruthy();
      fireEvent.press(screen.getByText(CREDIT));
      expect(openURL).toHaveBeenCalledWith(
        'https://www.openstreetmap.org/copyright',
      );
    });

    // A list kept from before reads a place picked since as a place; the
    // picker asks again on each visit, and the answer names the store.
    it('reads a place picked since it was listed as added', async () => {
      let picked = false;
      const place = {
        name: banksville.name,
        address: banksville.address,
        distanceKm: 1.8,
        credit: CREDIT,
      };
      const server = renderPicker(
        new EdgeServer().answersFrom(StorePlacesDocument, () => ({
          storePlaces: [
            picked
              ? { ...place, placeId: null, store: banksville }
              : { ...place, placeId: 'osm:way/9', store: null },
          ],
        })),
      );
      typeZip('15221');
      await server.answered(StorePlacesDocument);
      expect(screen.queryByText('Added')).toBeNull();

      picked = true;
      typeZip('15220');
      await server.answered(StorePlacesDocument, 2);
      typeZip('15221');
      await server.answered(StorePlacesDocument, 3);

      expect(screen.getByText('Added')).toBeTruthy();
    });

    it('becomes a store when picked, and joins the household’s', async () => {
      const server = renderPicker(
        householdApi(
          createsFromPlace(listsSaveALot()),
          new Map([['s-sal', 'Save-A-Lot']]),
        ),
      );
      typeZip('15221');
      await server.answered(StorePlacesDocument);

      fireEvent.press(screen.getByText('Save-A-Lot'));
      await server.answered(AddUsualStoreDocument);

      expect(server.requestsFor(CreateStoreFromPlaceDocument)).toEqual([
        { input: { placeId: 'osm:node/7' } },
      ]);
      expect(server.requestsFor(AddUsualStoreDocument)).toEqual([
        { input: { homeId: 'home-1', target: { storeId: 's-sal' } } },
      ]);
    });

    it('is added by its name when the search has lost it', async () => {
      const server = renderPicker(
        householdApi(
          createsByName(
            listsSaveALot().answers(CreateStoreFromPlaceDocument, {
              createStoreFromPlace: {
                __typename: 'ValidationError',
                code: 'VALIDATION_FAILED',
                issues: [{ path: 'placeId' }],
              },
            }),
          ),
          new Map(),
        ),
      );
      typeZip('15221');
      await server.answered(StorePlacesDocument);

      fireEvent.press(screen.getByText('Save-A-Lot'));
      await server.answered(AddUsualStoreDocument);

      expect(server.requestsFor(CreateStoreDocument)).toEqual([
        {
          input: expect.objectContaining({
            name: 'Save-A-Lot',
            homeId: 'home-1',
          }),
        },
      ]);
      expect(server.requestsFor(AddUsualStoreDocument)).toEqual([
        {
          input: {
            homeId: 'home-1',
            target: { storeId: mintedIdOf(server) },
          },
        },
      ]);
    });

    it('sends nothing for a second tap while it is becoming a store, and goes back once', async () => {
      const server = renderPicker(
        householdApi(
          createsFromPlace(listsSaveALot()).holds(CreateStoreFromPlaceDocument),
          new Map([['s-sal', 'Save-A-Lot']]),
        ),
      );
      typeZip('15221');
      await server.answered(StorePlacesDocument);

      fireEvent.press(screen.getByText('Save-A-Lot'));
      await server.receives(CreateStoreFromPlaceDocument);
      fireEvent.press(screen.getByText('Save-A-Lot'));

      await server.release(CreateStoreFromPlaceDocument);
      await server.answered(AddUsualStoreDocument);
      expect(server.requestsFor(CreateStoreFromPlaceDocument)).toHaveLength(1);
      expect(server.requestsFor(AddUsualStoreDocument)).toEqual([
        { input: { homeId: 'home-1', target: { storeId: 's-sal' } } },
      ]);
      expect(toastService.success).toHaveBeenCalledTimes(1);
      expect(usualStores()).toBeVisible();
    });

    it('makes nothing when the server does not answer', async () => {
      const server = renderPicker(
        listsSaveALot().fails(
          CreateStoreFromPlaceDocument,
          new NetworkRequestError('Network request failed'),
        ),
      );
      typeZip('15221');
      await server.answered(StorePlacesDocument);

      fireEvent.press(screen.getByText('Save-A-Lot'));
      await server.answered(CreateStoreFromPlaceDocument);

      expect(server.requestsFor(CreateStoreDocument)).toEqual([]);
      expect(server.requestsFor(AddUsualStoreDocument)).toEqual([]);
      expect(toastService.error).toHaveBeenCalledWith('Not available offline');
    });
  });

  it("adds a store the app doesn't know as the household's own, by its name", async () => {
    const server = renderPicker(
      householdApi(
        createsByName(
          new EdgeServer().answers(SearchStoresDocument, {
            storesConnection: { edges: [] },
          }),
        ),
        new Map(),
      ),
    );

    await searchFor(server, "Pete's Corner Market");
    fireEvent.press(screen.getByText("Not listed? Add “Pete's Corner Market”"));
    await server.answered(AddUsualStoreDocument);

    const [create] = server.requestsFor(CreateStoreDocument);
    expect(create?.input).toEqual({
      id: mintedIdOf(server),
      name: "Pete's Corner Market",
      homeId: 'home-1',
    });
    expect(server.requestsFor(AddUsualStoreDocument)).toEqual([
      {
        input: { homeId: 'home-1', target: { storeId: mintedIdOf(server) } },
      },
    ]);
  });

  it('adds a whole chain, and goes back saying so', async () => {
    const server = renderPicker(
      householdApi(
        new EdgeServer().answers(SearchStoresDocument, {
          storesConnection: {
            edges: [
              {
                node: {
                  id: 's-aldi-w',
                  name: 'ALDI Wilkinsburg',
                  address: '401 Penn Ave',
                  chain: { id: 'chain-aldi' },
                },
              },
            ],
          },
        }),
        new Map(),
      ),
      {
        seed: [theReference({ chains: [{ id: 'chain-aldi', name: 'ALDI' }] })],
      },
    );

    await searchFor(server, 'aldi');
    fireEvent.press(screen.getByText('ALDI (any store)'));
    await server.answered(AddUsualStoreDocument);
    await act(async () => undefined);

    expect(server.requestsFor(AddUsualStoreDocument)).toEqual([
      { input: { homeId: 'home-1', target: { chainId: 'chain-aldi' } } },
    ]);
    expect(toastService.success).toHaveBeenCalledWith('Added to your stores');
    expect(usualStores()).toBeVisible();
    expect(screen.queryByTestId(catalogTestIDs.storePickerDone)).toBeNull();
  });

  it("marks a store the household has, and doesn't add it twice", async () => {
    const server = renderPicker(
      new EdgeServer().answers(SearchStoresDocument, {
        storesConnection: { edges: [{ node: banksville }] },
      }),
    );

    await searchFor(server, 'giant');
    fireEvent.press(screen.getByText('Giant Eagle Banksville'));

    expect(screen.getByText('Added')).toBeTruthy();
    expect(server.requestsFor(AddUsualStoreDocument)).toEqual([]);
  });

  describe('several stores in one visit', () => {
    const names = () =>
      new Map([
        [banksville.id, banksville.name],
        ['s-sal', 'Save-A-Lot'],
        ['s-aldi', 'ALDI'],
        ['s-coop', 'East End Food Co-op'],
      ]);
    // Until a typed name asks again, Save-A-Lot is a place; then its store.
    const near15221 = (server = new EdgeServer()) =>
      server.answersFrom(StorePlacesDocument, ({ input }) => ({
        storePlaces:
          isRecord(input) && input.search
            ? [heldAt({ id: 's-sal', name: 'Save-A-Lot' })]
            : [
                saveALot,
                heldAt({ id: 's-aldi', name: 'ALDI' }),
                heldAt({ id: 's-coop', name: 'East End Food Co-op' }),
              ],
      }));
    const visit = (server: EdgeServer) =>
      renderPicker(householdApi(server, names()), { several: true });
    const listNear15221 = async (server: EdgeServer) => {
      typeZip('15221');
      await server.answered(StorePlacesDocument);
      expect(screen.getByText('East End Food Co-op')).toBeTruthy();
    };
    const added = (server: EdgeServer) =>
      server.requestsFor(AddUsualStoreDocument).map(storeIdOf);
    const removed = (server: EdgeServer) =>
      server.requestsFor(RemoveUsualStoreDocument).map(storeIdOf);

    it('adds each store tapped and stays open, until Done goes back', async () => {
      const server = visit(createsFromPlace(near15221()));
      await listNear15221(server);

      for (const [index, name] of [
        'Save-A-Lot',
        'ALDI',
        'East End Food Co-op',
      ].entries()) {
        fireEvent.press(screen.getByText(name));
        await server.answered(AddUsualStoreDocument, index + 1);
      }

      expect(within(rowOf('place:osm:node/7')).getByText('Added')).toBeTruthy();
      expect(within(rowOf('store:s-aldi')).getByText('Added')).toBeTruthy();
      expect(within(rowOf('store:s-coop')).getByText('Added')).toBeTruthy();
      expect(screen.getByTestId(catalogTestIDs.storePickerDone)).toBeVisible();
      expect(toastService.success).not.toHaveBeenCalled();

      fireEvent.press(screen.getByTestId(catalogTestIDs.storePickerDone));

      expect(usualStores()).toBeVisible();
      expect(added(server)).toEqual(['s-sal', 's-aldi', 's-coop']);
      expect(removed(server)).toEqual([]);
    });

    it('changes nothing when Done is tapped with nothing added', async () => {
      const server = visit(near15221());
      await listNear15221(server);

      fireEvent.press(screen.getByTestId(catalogTestIDs.storePickerDone));

      expect(usualStores()).toBeVisible();
      expect(added(server)).toEqual([]);
      expect(removed(server)).toEqual([]);
    });

    it('takes back a store added this visit on a second tap', async () => {
      const server = visit(near15221());
      await listNear15221(server);

      fireEvent.press(screen.getByText('ALDI'));
      await server.answered(AddUsualStoreDocument);
      fireEvent.press(screen.getByText('ALDI'));
      await server.answered(RemoveUsualStoreDocument);

      expect(removed(server)).toEqual(['s-aldi']);
      expect(within(rowOf('store:s-aldi')).queryByText('Added')).toBeNull();
    });

    it('takes back a place added this visit, from its place row', async () => {
      const server = visit(createsFromPlace(near15221()));
      await listNear15221(server);

      fireEvent.press(screen.getByText('Save-A-Lot'));
      await server.answered(AddUsualStoreDocument);
      fireEvent.press(screen.getByText('Save-A-Lot'));
      await server.answered(RemoveUsualStoreDocument);

      expect(removed(server)).toEqual(['s-sal']);
      expect(within(rowOf('place:osm:node/7')).queryByText('Added')).toBeNull();
    });

    it('takes back a place added this visit once the list names its store', async () => {
      const server = visit(createsFromPlace(near15221()));
      await listNear15221(server);
      fireEvent.press(screen.getByText('Save-A-Lot'));
      await server.answered(AddUsualStoreDocument);

      await searchFor(server, 'save', StorePlacesDocument, 2);
      expect(within(rowOf('store:s-sal')).getByText('Added')).toBeTruthy();
      fireEvent.press(screen.getByText('Save-A-Lot'));
      await server.answered(RemoveUsualStoreDocument);

      expect(removed(server)).toEqual(['s-sal']);
    });

    it('offers no tap on a store the household had before the visit', async () => {
      const server = visit(
        new EdgeServer().answers(SearchStoresDocument, {
          storesConnection: { edges: [{ node: banksville }] },
        }),
      );

      await searchFor(server, 'giant');

      const row = rowOf(`store:${banksville.id}`);
      expect(within(row).getByText('Added')).toBeTruthy();
      expect(offersNoTap(row)).toBe(true);
    });

    it('adds a typed name once, takes it back on a second tap, and reuses it on a third', async () => {
      const server = visit(
        createsByName(
          new EdgeServer().answers(SearchStoresDocument, {
            storesConnection: { edges: [] },
          }),
        ),
      );
      await searchFor(server, "Pete's Corner Market");

      fireEvent.press(
        screen.getByText("Not listed? Add “Pete's Corner Market”"),
      );
      await server.answered(AddUsualStoreDocument);
      const footer = screen.getByTestId(catalogTestIDs.storePickerUnlisted);
      expect(within(footer).getByText("Pete's Corner Market")).toBeTruthy();
      expect(within(footer).getByText('Added')).toBeTruthy();

      fireEvent.press(within(footer).getByText("Pete's Corner Market"));
      await server.answered(RemoveUsualStoreDocument);
      expect(
        screen.getByText("Not listed? Add “Pete's Corner Market”"),
      ).toBeTruthy();

      // Added again, it is the same store: no second one is made.
      fireEvent.press(
        screen.getByText("Not listed? Add “Pete's Corner Market”"),
      );
      await server.answered(AddUsualStoreDocument, 2);
      const minted = mintedIdOf(server);
      expect(server.requestsFor(CreateStoreDocument)).toHaveLength(1);
      expect(added(server)).toEqual([minted, minted]);
      expect(removed(server)).toEqual([minted]);
    });

    it('sends nothing for a second tap while a place is becoming a store', async () => {
      const server = visit(
        createsFromPlace(near15221()).holds(CreateStoreFromPlaceDocument),
      );
      await listNear15221(server);

      fireEvent.press(screen.getByText('Save-A-Lot'));
      await server.receives(CreateStoreFromPlaceDocument);
      expect(offersNoTap(rowOf('place:osm:node/7'))).toBe(true);
      fireEvent.press(screen.getByText('Save-A-Lot'));

      await server.release(CreateStoreFromPlaceDocument);
      await server.answered(AddUsualStoreDocument);
      expect(server.requestsFor(CreateStoreFromPlaceDocument)).toHaveLength(1);
      expect(added(server)).toEqual(['s-sal']);
      expect(removed(server)).toEqual([]);
    });
  });

  it.each([
    ['no connection', { isOnline: false, apiReachable: null }],
    ['the API down on working Wi-Fi', { isOnline: true, apiReachable: false }],
  ])(
    "says finding more stores needs a connection with %s, and lists the household's",
    (_cause, network) => {
      useStore.setState(network);
      renderPicker();

      expect(
        screen.getByText('Finding stores needs a connection'),
      ).toBeTruthy();
      expect(screen.getByText('Giant Eagle Banksville')).toBeTruthy();
      expect(screen.queryByTestId(catalogTestIDs.storePickerZip)).toBeNull();
    },
  );

  it('offline, says a term no held store has needs a connection to search wider, and offers the name', () => {
    useStore.setState({ isOnline: false, apiReachable: null });
    const server = renderPicker(new EdgeServer(), {
      seed: [aStore({ id: 'label-1', name: 'Corner Grocer' })],
    });

    fireEvent.changeText(
      screen.getByPlaceholderText('Search by store name or address'),
      'Pete',
    );

    expect(
      screen.getByText('Nothing on this device matches "Pete"'),
    ).toBeTruthy();
    expect(
      screen.getByText('Searching everything needs a connection.'),
    ).toBeTruthy();
    expect(screen.getByText('Not listed? Add “Pete”')).toBeTruthy();
    expect(server.requestsFor(SearchStoresDocument)).toEqual([]);
    expect(server.requestsFor(StorePlacesDocument)).toEqual([]);
  });

  it('says without an account that finding stores needs one, offers it, and still adds a typed name', () => {
    renderPicker();
    act(() => seedDevice(aDeviceProfile({ id: 'user-1' })));

    expect(screen.getByText(t('storePicker.needsAccountTitle'))).toBeVisible();
    fireEvent.press(screen.getByText(t('withoutAccount.create')));
    expect(alertService.alert).toHaveBeenCalledWith(
      t('withoutAccount.leaveTitle'),
      t('withoutAccount.leaveBody'),
      expect.any(Array),
    );

    fireEvent.changeText(
      screen.getByPlaceholderText('Search by store name or address'),
      'Pete',
    );
    expect(screen.getByText('Not listed? Add “Pete”')).toBeTruthy();
  });

  it('searches a store name as typed, never autocorrected', () => {
    renderPicker();

    expect(
      screen.getByPlaceholderText('Search by store name or address').props,
    ).toMatchObject({ autoCorrect: false });
  });

  describe('the zip code', () => {
    const near = (storePlaces: ReturnType<typeof heldAt>[]) =>
      new EdgeServer().answers(StorePlacesDocument, { storePlaces });

    it('is remembered once stores near it are listed', async () => {
      const server = renderPicker(near([]));

      typeZip('15220');
      await server.answered(StorePlacesDocument);

      expect(useStorePickerStore.getState().lastZip).toBe('15220');
    });

    it('lists the stores near the zip it remembered, as it opens', async () => {
      useStorePickerStore.setState({ lastZip: '15220' });
      const server = renderPicker(
        near([heldAt({ id: 's-near', name: 'Corner Market' })]),
      );

      await server.answered(StorePlacesDocument);

      expect(screen.getByDisplayValue('15220')).toBeTruthy();
      expect(screen.getByText('Corner Market')).toBeTruthy();
    });

    it('says a missing store can be added by typing its name', async () => {
      const server = renderPicker(
        near([heldAt({ id: 's-near', name: 'Corner Market' })]),
      );

      typeZip('15220');
      await server.answered(StorePlacesDocument);

      expect(screen.getByText('Corner Market')).toBeTruthy();
      expect(
        screen.getByText('Not on the list? Type its name to add it.'),
      ).toBeTruthy();
    });

    it('says so too when nothing is found nearby', async () => {
      const server = renderPicker(near([]));

      typeZip('15220');
      await server.answered(StorePlacesDocument);

      expect(screen.getByText('No stores found near here.')).toBeTruthy();
      expect(
        screen.getByText('Not on the list? Type its name to add it.'),
      ).toBeTruthy();
    });

    it('is refused on its field alone, and never remembered', async () => {
      const server = renderPicker(
        new EdgeServer().fails(
          StorePlacesDocument,
          aRefusal('VALIDATION_FAILED', { field: 'near.zip' }),
        ),
      );

      typeZip('00000');
      await server.answered(StorePlacesDocument);

      expect(
        screen.getByText(
          "That zip code isn't one we know yet. Try another, or search by name.",
        ),
      ).toBeTruthy();
      expect(
        screen.queryByText(
          'Search by name, or enter a zip code to see the stores near it.',
        ),
      ).toBeNull();
      expect(useStorePickerStore.getState().lastZip).toBeNull();
    });
  });

  describe('the prices mark', () => {
    // Mt. Lebanon has shelf prices of its own, Dormont a nearby branch's, and
    // Kroger Banksville neither. Asked without prices, the answer has none.
    const nearby = () =>
      new EdgeServer().answersFrom(StorePlacesDocument, ({ withPrices }) => {
        const row = (
          id: string,
          name: string,
          own: boolean,
          standIn: boolean,
        ) => ({
          ...heldAt({ id, name }),
          store: {
            id,
            name,
            ...(withPrices === true && {
              hasCollectedPrices: own,
              // A stand-in states only that it is one.
              priceStandIn: standIn ? {} : null,
            }),
          },
        });
        return {
          storePlaces: [
            row('s-ge-ml', 'Giant Eagle Mt. Lebanon', true, false),
            row('s-ge-d', 'Giant Eagle Dormont', false, true),
            row('s-kr-b', 'Kroger Banksville', false, false),
          ],
        };
      });
    const listNear15220 = async (server: EdgeServer) => {
      typeZip('15220');
      await server.answered(StorePlacesDocument);
      expect(screen.getByText('Kroger Banksville')).toBeTruthy();
    };
    const markOn = (storeId: string) =>
      within(rowOf(`store:${storeId}`)).queryByText('Has prices');

    it("marks a store priced from its own shelf prices or a nearby branch's", async () => {
      const server = renderPicker(nearby(), { pricesOn: true });

      await listNear15220(server);

      expect(server.requestsFor(StorePlacesDocument)).toEqual([
        expect.objectContaining({ withPrices: true }),
      ]);
      expect(markOn('s-ge-ml')).toBeTruthy();
      expect(markOn('s-ge-d')).toBeTruthy();
      expect(markOn('s-kr-b')).toBeNull();
    });

    it('marks none, and asks for no prices, with Budget & prices off', async () => {
      const server = renderPicker(nearby());

      await listNear15220(server);

      expect(server.requestsFor(StorePlacesDocument)).toEqual([
        expect.objectContaining({ withPrices: false }),
      ]);
      expect(screen.queryByText('Has prices')).toBeNull();
    });
  });

  describe('stores near me', () => {
    const location = () => requirePlatform('approximateLocation');
    // The mock's one `focus` is shared by every input; its `this` says which.
    const zipField = expect.objectContaining({
      props: expect.objectContaining({ testID: catalogTestIDs.storePickerZip }),
    });
    /** The focus spy, and what resolves once a field takes the keyboard. */
    const focusing = () => {
      const focus = jest.spyOn(TextInput.prototype, 'focus');
      const focused = new Promise<void>(resolve => {
        focus.mockImplementation(() => {
          resolve();
        });
      });
      return { focus, focused };
    };

    it('asks nothing when the picker opens', () => {
      const access = jest.spyOn(location(), 'access');
      renderPicker();

      expect(screen.getByText('Stores near me')).toBeTruthy();
      expect(screen.queryByText('Find stores near you')).toBeNull();
      expect(access).not.toHaveBeenCalled();
    });

    it('explains before the OS asks, and a decline leaves the zip code with no second prompt', async () => {
      jest.spyOn(location(), 'access').mockResolvedValue(null);
      const requestAccess = jest.spyOn(location(), 'requestAccess');
      const { focus, focused } = focusing();
      renderPicker();

      fireEvent.press(screen.getByText('Stores near me'));
      await act(async () => undefined);
      expect(screen.getByText('Find stores near you')).toBeTruthy();
      expect(requestAccess).not.toHaveBeenCalled();

      fireEvent.press(screen.getByText('Not now'));

      await act(() => focused);
      expect(focus.mock.contexts).toContainEqual(zipField);
      expect(screen.queryByText('Stores near me')).toBeNull();
      expect(requestAccess).not.toHaveBeenCalled();
    });

    it("offers the zip code when the OS prompt is declined, and doesn't ask again", async () => {
      jest.spyOn(location(), 'access').mockResolvedValue(null);
      const requestAccess = jest
        .spyOn(location(), 'requestAccess')
        .mockResolvedValue('denied');
      const { focus, focused } = focusing();
      renderPicker();

      fireEvent.press(screen.getByText('Stores near me'));
      await act(async () => undefined);
      fireEvent.press(
        screen.getByTestId(catalogTestIDs.storePickerNearMeContinue),
      );
      // The OS answers, and the decline renders; the field then takes focus.
      await act(async () => undefined);

      await act(() => focused);
      expect(focus.mock.contexts).toContainEqual(zipField);
      expect(screen.queryByText('Stores near me')).toBeNull();
      expect(requestAccess).toHaveBeenCalledTimes(1);
    });

    it('keeps a typed zip when the device cannot say where it is', async () => {
      jest.spyOn(location(), 'access').mockResolvedValue('granted');
      const where = jest
        .spyOn(location(), 'currentPlace')
        .mockResolvedValue(null);
      const server = renderPicker(
        new EdgeServer().answers(StorePlacesDocument, { storePlaces: [] }),
      );
      typeZip('15221');
      await server.answered(StorePlacesDocument);

      fireEvent.press(screen.getByText('Stores near me'));
      await act(async () => undefined);

      expect(where).toHaveBeenCalled();
      expect(
        screen.getByTestId(catalogTestIDs.storePickerZip),
      ).toHaveDisplayValue('15221');
    });

    it('lists stores near the device in place of the zip once it is found', async () => {
      jest.spyOn(location(), 'access').mockResolvedValue('granted');
      const where = jest
        .spyOn(location(), 'currentPlace')
        .mockResolvedValue({ lat: 40.44, lng: -79.88 });
      const server = renderPicker(
        new EdgeServer().answers(StorePlacesDocument, { storePlaces: [] }),
      );
      typeZip('15221');
      await server.answered(StorePlacesDocument);

      fireEvent.press(screen.getByText('Stores near me'));
      // The device says where it is, and the place renders.
      await act(async () => {
        await where.mock.results[0]?.value;
      });
      await server.answered(StorePlacesDocument, 2);

      expect(
        screen.getByTestId(catalogTestIDs.storePickerZip),
      ).toHaveDisplayValue('');
      expect(server.requestsFor(StorePlacesDocument)[1]).toMatchObject({
        input: { near: { point: { lat: 40.44, lng: -79.88 } } },
      });
    });
  });
});
