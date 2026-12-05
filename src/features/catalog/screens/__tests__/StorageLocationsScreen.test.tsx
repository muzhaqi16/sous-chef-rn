import React from 'react';
import { kitTestIDs } from '#components/testIDs';
import { act, screen, userEvent, within } from '@testing-library/react-native';
import {
  inputOf,
  landListSeed,
  recordMock,
  renderWithApollo,
} from '#/test-utils/apolloMockProvider';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import { stackRow } from '#/test-utils/fixtures/pantryFixtures';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { feedEngine } from '#apollo/feed/feedEngine';
import { operationLog } from '#/test-utils/operationLog';
import { useStore } from '#store';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { t, type TranslationKey } from '#i18n';
import { alertService } from '#services/alertService';
import {
  ErrorCode,
  ErrorDisposition,
  StorageType,
} from '#graphql/generated/schemaTypes';
import {
  CreateStorageLocationDocument,
  DeleteStorageLocationDocument,
  MarkStorageLocationAsDefaultDocument,
  UpdateStorageLocationDocument,
} from '#features/catalog/graphql/storageLocation.generated';
import { StorageLocationCard } from '#features/catalog/ui/StorageLocationCard';
import { StorageLocationSheet } from '#features/catalog/ui/StorageLocationSheet/StorageLocationSheet';
import type { StorageLocationFormValues } from '#features/catalog/ui/StorageLocationForm';
import { DetailTemplate } from '#components/templates/DetailTemplate';
import { StorageLocationsScreen } from '../StorageLocationsScreen';
import type { StorageLocationFields } from '#entities/home/homeRows.generated';

jest.mock('#hooks/navigation/useAppNavigation');

let log = operationLog();

const HOME_ID = 'home-1';

/** A location as the feed lands it; the rest is completed from the SDL. */
type LocationNode = Pick<
  StorageLocationFields,
  'id' | 'name' | 'type' | 'isDefault' | 'sortOrder'
> & {
  __typename: 'StorageLocation';
  parentLocation: { __typename: 'StorageLocation'; id: string } | null;
};

const location = (
  id: string,
  name: string,
  over: Partial<LocationNode> = {},
): LocationNode => ({
  __typename: 'StorageLocation',
  id,
  name,
  type: StorageType.Cabinet,
  isDefault: false,
  sortOrder: 0,
  parentLocation: null,
  ...over,
});

const PANTRY = location('loc-pantry', 'Pantry', { isDefault: true });
const KITCHEN = location('loc-kitchen', 'Kitchen', { sortOrder: 1 });
const FRIDGE = location('loc-fridge', 'Fridge', {
  sortOrder: 2,
  parentLocation: { __typename: 'StorageLocation', id: KITCHEN.id },
});

/** Stacks of the home's pantry, each held in `locationId`. */
const stacksIn = (locationId: string, count: number) =>
  Array.from({ length: count }, (_, index) => ({
    ...stackRow('pantry-1', { id: `stack-${locationId}-${index}` }),
    storageLocation: { __typename: 'StorageLocation', id: locationId },
  }));

function openLocations({
  held = [PANTRY, KITCHEN, FRIDGE],
  homesHeld = true,
  stacks = [],
  answers = [],
}: {
  held?: LocationNode[];
  /** Whether the feed has read the homes the person reaches. */
  homesHeld?: boolean;
  stacks?: ReturnType<typeof stacksIn>;
  answers?: ReturnType<typeof recordMock>[];
} = {}) {
  if (homesHeld) {
    holdHomes([{ id: HOME_ID, name: 'Home' }]);
    // A nested row lands whole when it is not yet held, so each row lands
    // before anything that names it.
    landListSeed(
      held.map(node => ({
        ...node,
        version: 1,
        homeId: HOME_ID,
        parentLocation: null,
      })),
    );
    landListSeed(
      held.flatMap(({ id, parentLocation }) =>
        parentLocation?.id
          ? [
              {
                __typename: 'StorageLocation',
                id,
                parentLocation: {
                  __typename: 'StorageLocation',
                  id: parentLocation.id,
                },
              },
            ]
          : [],
      ),
    );
    landListSeed(stacks);
  }
  renderWithApollo(
    <StorageLocationsScreen route={{ params: { homeId: HOME_ID } }} />,
    {
      links: [log.link],
      operationMocks: answers.map(answer => answer.mock),
    },
  );
}

const cardOf = (name: string) => {
  const card = screen
    .UNSAFE_getAllByType(StorageLocationCard)
    .find(each => each.props.location.name === name);
  if (!card) throw new Error(`no card for ${name}`);
  return card;
};

const cardNames = () =>
  screen
    .UNSAFE_getAllByType(StorageLocationCard)
    .map(card => card.props.location.name);

const sheet = () => screen.UNSAFE_getByType(StorageLocationSheet);

const VALUES: StorageLocationFormValues = {
  name: 'Garage shelf',
  type: StorageType.Cabinet,
  parentLocationId: null,
  description: null,
  temperature: null,
  color: null,
  isClimateControlled: null,
  capacity: null,
  capacityUnit: null,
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

const pressIn = async (name: string, label: string) => {
  await userEvent.setup().press(within(cardOf(name)).getByText(label));
};

holdListsInReplica();

beforeEach(() => {
  jest.clearAllMocks();
  log = operationLog();
  resetSessionScopedStores();
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'cook@example.com',
      emailVerified: true,
      onBoarded: true,
    },
    selectedHomeId: HOME_ID,
    selectedPantryId: 'pantry-1',
    isOnline: true,
    apiReachable: true,
  });
});

describe('the storage locations', () => {
  it('say they are loading while the homes are not held', () => {
    openLocations({ homesHeld: false });

    expect(screen.getByTestId(kitTestIDs.stateLoading)).toBeTruthy();
  });

  it('say they are offline rather than that there are none', () => {
    useStore.setState({ isOnline: false, apiReachable: false });
    openLocations({ homesHeld: false });

    expect(screen.getByTestId(kitTestIDs.stateOffline)).toBeTruthy();
    expect(
      screen.queryByText(t('storageLocations.noLocations')),
    ).not.toBeOnTheScreen();
  });

  it('ask the feed for what changed on a pull', () => {
    const catchUp = jest.spyOn(feedEngine, 'catchUp').mockReturnValue();
    openLocations();

    act(() => {
      screen.UNSAFE_getByType(DetailTemplate).props.onRefresh();
    });

    expect(catchUp).toHaveBeenCalled();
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
  it('is offered when there are none', async () => {
    openLocations({ held: [] });

    await userEvent.setup().press(screen.getByText(t('labels.addLocation')));

    expect(sheet().props.visible).toBe(true);
    expect(sheet().props.initialData).toBeNull();
  });

  it('is offered from the header', async () => {
    openLocations();

    await userEvent
      .setup()
      .press(screen.getByLabelText(t('labels.addLocation')));

    expect(sheet().props.visible).toBe(true);
  });

  it('is sent as the sheet fills it', async () => {
    const create = recordMock(CreateStorageLocationDocument, { held: true });
    openLocations({ answers: [create] });

    act(() => {
      void sheet().props.onSubmit(VALUES);
    });
    await log.requested(CreateStorageLocationDocument);

    expect(inputOf(create.fired[0] ?? {})).toMatchObject({
      name: 'Garage shelf',
      homeId: HOME_ID,
    });
  });

  it('keeps the sheet open when refused', async () => {
    openLocations({
      answers: [
        recordMock(CreateStorageLocationDocument, {
          data: {
            createStorageLocation: {
              __typename: 'ValidationError',
              code: ErrorCode.ValidationFailed,
              disposition: ErrorDisposition.Fail,
              message: 'No',
              issues: [{ path: 'input.name' }],
            },
          },
        }),
      ],
    });

    let closes: unknown;
    await act(async () => {
      closes = await sheet().props.onSubmit(VALUES);
    });

    expect(closes).toBe(false);
  });
});

describe('a location', () => {
  it('is edited in place, keeping its parent', async () => {
    const update = recordMock(UpdateStorageLocationDocument, { held: true });
    openLocations({ answers: [update] });

    await pressIn('Fridge', t('labels.edit'));
    expect(sheet().props.initialData).toMatchObject({
      id: FRIDGE.id,
      parentLocationId: KITCHEN.id,
    });
    act(() => {
      void sheet().props.onSubmit({ ...VALUES, name: 'Big fridge' });
    });
    await log.requested(UpdateStorageLocationDocument);

    expect(inputOf(update.fired[0] ?? {})).toMatchObject({
      id: FRIDGE.id,
      name: 'Big fridge',
    });
  });

  it('is made the default', async () => {
    const mark = recordMock(MarkStorageLocationAsDefaultDocument, {
      held: true,
    });
    openLocations({ answers: [mark] });

    await pressIn('Kitchen', t('labels.setDefault'));
    await log.requested(MarkStorageLocationAsDefaultDocument);

    expect(inputOf(mark.fired[0] ?? {})).toEqual({ id: KITCHEN.id });
  });

  it('is deleted once confirmed when it is empty', async () => {
    const remove = recordMock(DeleteStorageLocationDocument, { held: true });
    openLocations({ answers: [remove] });

    await pressIn('Fridge', t('labels.delete'));
    await answerAlert(t('labels.delete'));
    await log.requested(DeleteStorageLocationDocument);

    expect(inputOf(remove.fired[0] ?? {})).toEqual({ id: FRIDGE.id });
  });

  const undeletable: Array<
    [string, string, LocationNode[], TranslationKey, number]
  > = [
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
      const remove = recordMock(DeleteStorageLocationDocument, { held: true });
      openLocations({
        held,
        stacks: stacksIn('loc-kitchen', stacked),
        answers: [remove],
      });

      await pressIn(name, t('labels.delete'));

      expect(alertService.alert).toHaveBeenCalledWith(
        t(title),
        expect.any(String),
        expect.any(Array),
      );
      expect(remove.fired).toEqual([]);
    },
  );
});
