import { act } from '@testing-library/react-native';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  queueDrained,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { anAccount } from '#/test-utils/builders/account';
import { addDaysToKey } from '#domain/dateKey';
import {
  usePantryItem,
  usePantryItemBatch,
} from '#entities/pantryItem/pantryItemData';
import { UpdatePantryItemDocument } from '#features/pantry/graphql/pantry.generated';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { todayKey } from '#utils/dateUtils';
import { useFreezeStack } from '../useFreezeStack';

const SOON = addDaysToKey(todayKey(), 2);
const FROZEN_UNTIL = addDaysToKey(todayKey(), 90);

const FRIDGE = {
  id: 'location-Kitchen Fridge',
  name: 'Kitchen Fridge',
  type: 'REFRIGERATOR',
} as const;
const GARAGE = {
  id: 'garage',
  name: 'Garage Freezer',
  type: 'FREEZER',
} as const;
const CHEST = {
  id: 'chest',
  name: 'Chest Freezer',
  type: 'FREEZER',
} as const;

/** Label-dated beef in the fridge, two days from its date. */
function onDevice(
  server: EdgeServer,
  freezers: readonly (typeof GARAGE | typeof CHEST)[] = [GARAGE],
  realLinks = false,
) {
  const dates = {
    expiresOn: SOON,
    expiryKind: 'LABEL',
    ifFrozenExpiresOn: FROZEN_UNTIL,
    ifFrozenExpiryKind: 'PERISHABLE_ESTIMATE',
  } as const;
  return renderHookOnDevice(
    () => ({
      freeze: useFreezeStack(),
      stack: usePantryItem('beef'),
      batch: usePantryItemBatch('b1'),
    }),
    {
      seed: [
        anAccount({ id: 'user-1' }),
        aPantry({
          id: 'p1',
          locations: [FRIDGE, ...freezers],
          items: [
            aPantryItem({
              id: 'beef',
              name: 'Beef',
              storageState: 'REFRIGERATED',
              storageLocation: 'Kitchen Fridge',
              ...dates,
              batches: [
                aPantryItemBatch({ id: 'b1', isExpiryManual: true, ...dates }),
              ],
            }),
          ],
        }),
      ],
      link: server.link,
      realLinks,
    },
  ).result;
}

const inputs = (server: EdgeServer) =>
  server.requestsFor(UpdatePantryItemDocument).map(({ input }) => input);

beforeEach(() => {
  jest.clearAllMocks();
});

it.each([
  { home: 'one freezer', freezers: [GARAGE], place: 'Garage Freezer' },
  { home: 'no freezer', freezers: [], place: null },
  { home: 'two freezers', freezers: [GARAGE, CHEST], place: null },
])('in a home with $home, keeps the stack in: $place', async row => {
  const server = new EdgeServer();
  const device = onDevice(server, row.freezers);

  act(() => {
    void device.current.freeze('beef');
  });
  await server.receives(UpdatePantryItemDocument);

  expect(device.current.stack).toMatchObject({
    storageState: 'FROZEN',
    storageLocationName: row.place,
    expiresOn: FROZEN_UNTIL,
    expiryKind: 'PERISHABLE_ESTIMATE',
    ifFrozenExpiresOn: null,
  });
  expect(device.current.batch).toMatchObject({ expiresOn: FROZEN_UNTIL });
  expect(inputs(server)).toEqual([
    expect.objectContaining({
      storage: {
        storageState: 'FROZEN',
        storageLocation: row.place ? { id: 'garage' } : null,
      },
    }),
  ]);
  // The server dates it: a date sent would read as one the person typed.
  expect(inputs(server)[0]).not.toHaveProperty('expiresOn');
});

it('stands offline, Undo puts back its place and dates, and both are sent on reconnecting', async () => {
  const server = new EdgeServer().answers(UpdatePantryItemDocument, {
    updatePantryItem: null,
  });
  const device = onDevice(server, [GARAGE], true);
  act(() => {
    useStore.setState({ isOnline: false, apiReachable: null });
  });

  await act(() => device.current.freeze('beef'));
  expect(device.current.stack).toMatchObject({
    storageState: 'FROZEN',
    expiresOn: FROZEN_UNTIL,
  });

  const [, options] = jest.mocked(toastService.success).mock.calls[0] ?? [];
  await act(async () => options?.action?.onPress());
  expect(device.current.stack).toMatchObject({
    storageState: 'REFRIGERATED',
    storageLocationName: 'Kitchen Fridge',
    expiresOn: SOON,
    expiryKind: 'LABEL',
    ifFrozenExpiresOn: FROZEN_UNTIL,
  });
  expect(device.current.batch).toMatchObject({ expiresOn: SOON });
  expect(inputs(server)).toEqual([]);

  act(() => {
    useStore.setState({ isOnline: true, apiReachable: true });
  });
  await queueDrained();
  expect(inputs(server)).toEqual([
    expect.objectContaining({
      storage: { storageState: 'FROZEN', storageLocation: { id: 'garage' } },
    }),
    expect.objectContaining({
      storage: {
        storageState: 'REFRIGERATED',
        storageLocation: { id: 'location-Kitchen Fridge' },
      },
    }),
  ]);
});

it('puts the stack back and confirms nothing on a refusal', async () => {
  const server = new EdgeServer().answers(UpdatePantryItemDocument, {
    updatePantryItem: {
      __typename: 'ValidationError',
      code: 'VALIDATION_FAILED',
      message: 'No',
      issues: [],
    },
  });
  const device = onDevice(server);

  await act(() => device.current.freeze('beef'));
  await queueDrained();

  expect(device.current.stack).toMatchObject({
    storageState: 'REFRIGERATED',
    expiresOn: SOON,
  });
  expect(toastService.success).not.toHaveBeenCalled();
});

it('says a stack the device does not hold was not moved', async () => {
  const alert = jest.spyOn(alertService, 'alert').mockImplementation();
  const device = onDevice(new EdgeServer());

  await act(() => device.current.freeze('gone'));

  expect(alert).toHaveBeenCalledTimes(1);
  expect(toastService.success).not.toHaveBeenCalled();
});
