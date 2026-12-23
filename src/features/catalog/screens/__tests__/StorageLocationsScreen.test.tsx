import {
  act,
  fireEvent,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { reachRead, reachReads } from '#/test-utils/builders/feed';
import { aHome } from '#/test-utils/builders/home';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderScreenOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  aStorageLocation,
  type StorageLocationSeed,
} from '#/test-utils/builders/storageLocation';
import { kitTestIDs } from '#components/testIDs';
import { catalogTestIDs } from '#features/catalog/testIDs';
import {
  CreateStorageLocationDocument,
  DeleteStorageLocationDocument,
  MarkStorageLocationAsDefaultDocument,
  UpdateStorageLocationDocument,
} from '#features/catalog/graphql/storageLocation.generated';
import { translateIn, type TranslationKey } from '#i18n';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { catalogScreens } from '../registration';
import { pullToRefresh } from '#/test-utils/pullToRefresh';

const t = translateIn('catalog');

const HOME_ID = 'h1';

const PANTRY = aStorageLocation({
  id: 'loc-pantry',
  name: 'Pantry',
  type: 'CABINET',
  isDefault: true,
});
// The id a stack the pantry builder keeps in "Kitchen" names.
const KITCHEN = aStorageLocation({
  id: 'location-Kitchen',
  name: 'Kitchen',
  type: 'CABINET',
  sortOrder: 1,
});
const FRIDGE = aStorageLocation({
  id: 'loc-fridge',
  name: 'Fridge',
  type: 'CABINET',
  sortOrder: 2,
  parentId: KITCHEN.id,
});

/** The locations screen of a home keeping food in `held`, `stacked` of its stacks in the kitchen. */
function openLocations({
  held = [PANTRY, KITCHEN, FRIDGE],
  homeHeld = true,
  stacked = 0,
  server = new EdgeServer(),
  feed = false,
}: {
  held?: readonly StorageLocationSeed[];
  /** Whether the feed has read the home. */
  homeHeld?: boolean;
  stacked?: number;
  server?: EdgeServer;
  /** Whether the person's change feed runs. */
  feed?: boolean;
} = {}) {
  renderScreenOnDevice(
    catalogScreens.StorageLocations,
    { name: 'StorageLocations', params: { homeId: HOME_ID } },
    {
      seed: [
        anAccount(),
        ...(homeHeld
          ? [
              aHome({ id: HOME_ID, locations: held }),
              aPantry({
                id: 'pantry-1',
                homeId: HOME_ID,
                items: Array.from({ length: stacked }, (_, index) =>
                  aPantryItem({
                    id: `stack-${index}`,
                    storageLocation: 'Kitchen',
                  }),
                ),
              }),
            ]
          : []),
      ],
      link: server.link,
      feed,
    },
  );
  return server;
}

/** The names of the location cards, in the order they show. */
const cardNames = () =>
  screen
    .getAllByText(/^(Pantry|Kitchen|Fridge)$/)
    .map(node => String(node.props.children));

/** The card titled `name`: the nearest ancestor of its title holding its actions. */
const cardOf = (name: string) => {
  let card = screen.getByText(name);
  while (card.parent && !within(card).queryByText(t('labels.delete'))) {
    card = card.parent;
  }
  return card;
};

const pressIn = async (name: string, label: string) => {
  await userEvent.setup().press(within(cardOf(name)).getByText(label));
};

/** Presses a button of the last alert raised. */
async function answerAlert(text: string) {
  const [, , buttons] = jest.mocked(alertService.alert).mock.lastCall ?? [];
  const onPress = buttons?.find(button => button.text === text)?.onPress;
  if (!onPress) throw new Error(`no "${text}" in the last alert`);
  await act(async () => {
    onPress();
  });
}

/** Names the location in the open sheet and confirms it with `confirm`. */
async function nameAndConfirm(name: string, confirm: string) {
  fireEvent.changeText(
    screen.getByPlaceholderText(t('storageLocationForm.namePlaceholder')),
    name,
  );
  await userEvent.setup().press(screen.getByLabelText(confirm));
}

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => useStore.setState({ isOnline: true, apiReachable: true }));

describe('the storage locations', () => {
  it('say they are loading while the home is not held', () => {
    openLocations({ homeHeld: false });

    expect(screen.getByTestId(kitTestIDs.stateLoading)).toBeTruthy();
  });

  it('say they are offline rather than that there are none', () => {
    useStore.setState({ isOnline: false, apiReachable: false });
    openLocations({ homeHeld: false });

    expect(screen.getByTestId(kitTestIDs.stateOffline)).toBeTruthy();
    expect(
      screen.queryByText(t('storageLocations.noLocations')),
    ).not.toBeOnTheScreen();
  });

  it('ask the feed for what changed on a pull', async () => {
    const server = openLocations({ feed: true });
    await reachRead(server);

    await pullToRefresh(
      screen.getByTestId(catalogTestIDs.storageLocationsScroll),
    );
    await reachRead(server, 2);

    expect(reachReads(server)).toHaveLength(2);
  });

  it('nest sub-locations in the tree view', async () => {
    openLocations({ held: [{ ...FRIDGE, sortOrder: 0 }, KITCHEN] });
    expect(cardNames()).toEqual(['Fridge', 'Kitchen']);

    await userEvent
      .setup()
      .press(screen.getByText(t('storageLocations.treeView')));

    expect(cardNames()).toEqual(['Kitchen', 'Fridge']);
  });
});

describe('a new location', () => {
  it.each([
    ['when there are none', [], t('labels.addLocation'), 'text'],
    ['from the header', undefined, t('labels.addLocation'), 'label'],
  ] as const)('is offered %s', async (_, held, label, by) => {
    openLocations({ held });

    await userEvent
      .setup()
      .press(
        by === 'text' ? screen.getByText(label) : screen.getByLabelText(label),
      );

    expect(
      screen.getByText(t('storageLocationSheet.addTitle')),
    ).toBeOnTheScreen();
  });

  it('is sent with what the sheet states, for its home', async () => {
    const server = openLocations({
      server: new EdgeServer().holds(CreateStorageLocationDocument),
    });
    await userEvent
      .setup()
      .press(screen.getByLabelText(t('labels.addLocation')));

    await nameAndConfirm('Garage shelf', t('labels.create'));
    await server.receives(CreateStorageLocationDocument);

    expect(
      server.requestsFor(CreateStorageLocationDocument)[0]?.input,
    ).toMatchObject({
      name: 'Garage shelf',
      homeId: HOME_ID,
    });
  });

  it('keeps its sheet open when refused', async () => {
    const server = openLocations({
      server: new EdgeServer().answers(CreateStorageLocationDocument, {
        createStorageLocation: {
          __typename: 'ValidationError',
          code: 'VALIDATION_FAILED',
          disposition: 'FAIL',
          message: 'No',
          issues: [{ path: 'input.name' }],
        },
      }),
    });
    await userEvent
      .setup()
      .press(screen.getByLabelText(t('labels.addLocation')));

    await nameAndConfirm('Garage shelf', t('labels.create'));
    await server.answered(CreateStorageLocationDocument);

    expect(
      screen.getByText(t('storageLocationSheet.addTitle')),
    ).toBeOnTheScreen();
  });
});

describe('a location', () => {
  it('is edited in place, keeping its parent', async () => {
    const server = openLocations({
      server: new EdgeServer().holds(UpdateStorageLocationDocument),
    });

    await pressIn('Fridge', t('labels.edit'));
    expect(screen.getByDisplayValue('Fridge')).toBeOnTheScreen();
    await nameAndConfirm('Big fridge', t('labels.update'));
    await server.receives(UpdateStorageLocationDocument);

    expect(
      server.requestsFor(UpdateStorageLocationDocument)[0]?.input,
    ).toMatchObject({
      id: FRIDGE.id,
      name: 'Big fridge',
      parentLocationId: KITCHEN.id,
    });
  });

  it('is edited keeping the temperature and capacity it holds', async () => {
    const server = openLocations({
      held: [
        PANTRY,
        KITCHEN,
        {
          ...FRIDGE,
          name: 'Drinks fridge',
          storageState: 'REFRIGERATED',
          capacity: { value: 40, unitText: 'litres' },
        },
      ],
      server: new EdgeServer().holds(UpdateStorageLocationDocument),
    });

    await pressIn('Drinks fridge', t('labels.edit'));
    await nameAndConfirm('Big fridge', t('labels.update'));
    await server.receives(UpdateStorageLocationDocument);

    expect(
      server.requestsFor(UpdateStorageLocationDocument)[0]?.input,
    ).toMatchObject({
      id: FRIDGE.id,
      storageState: 'REFRIGERATED',
      capacity: { value: 40, unitText: 'litres' },
    });
  });

  it('is made the default, against the version the device holds', async () => {
    const server = openLocations({
      server: new EdgeServer().holds(MarkStorageLocationAsDefaultDocument),
    });

    await pressIn('Kitchen', t('labels.setDefault'));
    await server.receives(MarkStorageLocationAsDefaultDocument);

    expect(
      server.requestsFor(MarkStorageLocationAsDefaultDocument)[0]?.input,
    ).toEqual({
      id: KITCHEN.id,
      version: 1,
    });
  });

  it('is deleted once confirmed when it is empty', async () => {
    const server = openLocations({
      server: new EdgeServer().holds(DeleteStorageLocationDocument),
    });

    await pressIn('Fridge', t('labels.delete'));
    await answerAlert(t('labels.delete'));
    await server.receives(DeleteStorageLocationDocument);

    expect(server.requestsFor(DeleteStorageLocationDocument)[0]?.input).toEqual(
      {
        id: FRIDGE.id,
      },
    );
  });

  const undeletable: [
    string,
    string,
    readonly StorageLocationSeed[],
    TranslationKey<'catalog'>,
    number,
  ][] = [
    [
      'the default',
      'Pantry',
      [PANTRY],
      'storageLocations.cantDeleteDefaultTitle',
      0,
    ],
    [
      'one holding items',
      'Kitchen',
      [KITCHEN],
      'storageLocations.cantDeleteTitle',
      3,
    ],
    [
      'one with sub-locations',
      'Kitchen',
      [KITCHEN, FRIDGE],
      'storageLocations.cantDeleteTitle',
      0,
    ],
  ];

  it.each(undeletable)(
    'is not deleted when it is %s',
    async (_, name, held, title, stacked) => {
      const server = openLocations({ held, stacked });

      await pressIn(name, t('labels.delete'));

      expect(alertService.alert).toHaveBeenCalledWith(
        t(title),
        expect.any(String),
        expect.any(Array),
      );
      expect(server.requestsFor(DeleteStorageLocationDocument)).toEqual([]);
    },
  );
});
