import {
  act,
  fireEvent,
  screen,
  userEvent,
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
  runOut = 0,
  server = new EdgeServer(),
  feed = false,
}: {
  held?: readonly StorageLocationSeed[];
  /** Whether the feed has read the home. */
  homeHeld?: boolean;
  stacked?: number;
  /** How many of those have none left. */
  runOut?: number;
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
                    ...(index < runOut && { quantity: 0 }),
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

/** The card of the location named `name`, which a tap opens. */
const cardOf = (name: string) =>
  screen.getByRole('button', { name: new RegExp(`^${name}, `) });

/** Runs an action under the pull of the card named `name`. */
const pull = (name: string, actionName: 'edit' | 'delete') =>
  fireEvent(cardOf(name), 'accessibilityAction', {
    nativeEvent: { actionName },
  });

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

  it('say what each is inside, or nest it there in the tree view', async () => {
    openLocations({ held: [{ ...FRIDGE, sortOrder: 0 }, KITCHEN] });
    expect(cardNames()).toEqual(['Fridge', 'Kitchen']);
    expect(screen.getByText('Inside Kitchen')).toBeVisible();

    await userEvent
      .setup()
      .press(screen.getByText(t('storageLocations.treeView')));

    expect(cardNames()).toEqual(['Kitchen', 'Fridge']);
    expect(screen.queryByText('Inside Kitchen')).not.toBeOnTheScreen();
    expect(cardOf('Fridge')).toHaveAccessibleName(/Inside Kitchen/);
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

    await userEvent.setup().press(cardOf('Fridge'));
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

  it('can go in any other location but one inside it', async () => {
    openLocations();
    await userEvent.setup().press(cardOf('Kitchen'));

    // Each has its card behind the sheet; a choice of parent shows its name again.
    expect(screen.getAllByText('Pantry')).toHaveLength(2);
    expect(screen.getAllByText('Kitchen')).toHaveLength(1);
    expect(screen.getAllByText('Fridge')).toHaveLength(1);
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

    pull('Drinks fridge', 'edit');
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

    // Pantry is the default, so the first star is Kitchen's.
    const [star] = screen.getAllByLabelText(t('labels.setDefault'));
    await userEvent.setup().press(star!);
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

    pull('Fridge', 'delete');
    await answerAlert(t('labels.delete'));
    await server.receives(DeleteStorageLocationDocument);

    expect(server.requestsFor(DeleteStorageLocationDocument)[0]?.input).toEqual(
      {
        id: FRIDGE.id,
      },
    );
  });

  const cantDelete = (name: string, description: string) =>
    t('storageLocations.cantDeleteWithItems', { name, description });
  const undeletable: {
    what: string;
    name: string;
    held: readonly StorageLocationSeed[];
    stacked?: number;
    runOut?: number;
    title?: TranslationKey<'catalog'>;
    says: string;
  }[] = [
    {
      what: 'the default',
      name: 'Pantry',
      held: [PANTRY],
      title: 'storageLocations.cantDeleteDefaultTitle',
      says: t('storageLocations.cantDeleteDefaultMessage'),
    },
    {
      what: 'one holding items, some of them run out',
      name: 'Kitchen',
      held: [KITCHEN],
      stacked: 3,
      runOut: 1,
      says: cantDelete('Kitchen', '2 items & 1 item that has run out'),
    },
    {
      what: 'one whose only food has run out',
      name: 'Kitchen',
      held: [KITCHEN],
      stacked: 2,
      runOut: 2,
      says: cantDelete('Kitchen', '2 items that have run out'),
    },
    {
      what: 'one with sub-locations',
      name: 'Kitchen',
      held: [KITCHEN, FRIDGE],
      says: cantDelete('Kitchen', '1 sub-location'),
    },
  ];

  it.each(undeletable)(
    'is not deleted when it is $what',
    async ({
      name,
      held,
      stacked,
      runOut,
      title = 'storageLocations.cantDeleteTitle',
      says,
    }) => {
      const server = openLocations({ held, stacked, runOut });

      pull(name, 'delete');

      expect(alertService.alert).toHaveBeenCalledWith(
        t(title),
        says,
        expect.any(Array),
      );
      expect(server.requestsFor(DeleteStorageLocationDocument)).toEqual([]);
    },
  );
});
