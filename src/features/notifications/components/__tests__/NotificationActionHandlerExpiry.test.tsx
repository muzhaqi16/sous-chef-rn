import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  inputOf,
  landListSeed,
  recordMock,
  renderWithApollo,
} from '#/test-utils/apolloMockProvider';
import { heldStack } from '#/test-utils/fixtures/pantryFixtures';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { drainTimers } from '#/test-utils/drainTimers';
import {
  NotificationCategory,
  NotificationType,
  Priority,
  StockCheckAnswer,
} from '#graphql/generated/schemaTypes';
import {
  RecordPantryStockCheckDocument,
  StockCheckOfStacksDocument,
} from '#features/pantry/hooks/useStockCheck.generated';
import { pantryTestIDs } from '#features/pantry/testIDs';
import type { DisplayNotification } from '#features/notifications/utils/toDisplayNotification';
import { NotificationActionHandler } from '../NotificationActionHandler';

jest.mock('#hooks/navigation/useAppNavigation');
jest.mock('#hooks/app/useToday', () => ({ useToday: () => '2026-11-15' }));
// Stock checks are a capability; every other flag reads as the build has it.
let mockStockChecks = true;
jest.mock('#hooks/settings/useFeatureFlag', () => {
  const actual = jest.requireActual('#hooks/settings/useFeatureFlag');
  return {
    useFeatureFlag: (flag: string) =>
      flag === 'pantryTrackingFoundation'
        ? mockStockChecks
        : actual.useFeatureFlag(flag),
  };
});
jest.mock('#features/pantry/hooks/useCurrentPantry', () => ({
  useCurrentPantry: () => ({
    pantry: { id: 'P1', name: 'Kitchen' },
    currentHome: { id: 'H1' },
  }),
}));
jest.mock('#store/useAppStore', () => ({
  useAppStore: <T,>(
    selector: (state: { setHomeAndPantry: jest.Mock }) => T,
  ): T => selector({ setHomeAndPantry: jest.fn() }),
  // No account is held, so amounts read in the device's own system.
  useUser: () => null,
}));
jest.mock(
  '#features/notifications/components/InvitationAcceptanceModal',
  () => ({ InvitationAcceptanceModal: () => null }),
);

const reminder = (
  overrides: Partial<DisplayNotification>,
): DisplayNotification => ({
  id: 'n1',
  type: NotificationType.ExpiryReminder,
  isAuthoredContent: false,
  category: NotificationCategory.Pantry,
  priority: Priority.Normal,
  data: {
    __typename: 'ExpiryReminderNotificationData',
    itemName: 'Milk',
    daysUntilExpiry: 2,
    expiresOn: '2026-11-16',
    isMultiBatch: false,
    batchOpenedAt: null,
    batchAddedAt: null,
  },
  isTest: false,
  details: null,
  pantryItemId: null,
  sentAt: '2026-11-14T08:00:00Z',
  isRead: true,
  requiresAction: true,
  actionType: 'VIEW_EXPIRING_ITEMS',
  ...overrides,
});

const digest = (...items: { name: string; pantryItemId: string }[]) =>
  reminder({
    data: {
      __typename: 'ExpiryDigestNotificationData',
      itemCount: items.length,
      items: items.map(item => ({
        __typename: 'NotificationPantryItem',
        expiryKind: null,
        ...item,
      })),
    },
  });

const stack = (id: string, itemName: string, version = 1) => ({
  id,
  version,
  pantryId: 'P1',
  itemName,
  unit: { id: 'unit-lb', symbol: 'lb' },
  packageSize: null,
  netWeightUnit: null,
});

/** The stacks a check names, held as the pantry's rows; the server names their ids. */
const named = (...stacks: ReturnType<typeof stack>[]) => {
  landListSeed(stacks.map(row => ({ __typename: 'PantryItem', ...row })));
  return stacks.map(({ id, version }) => ({ id, version }));
};

holdListsInReplica();

/** Renders the handler and opens `notification` the way a tap does. */
const open = async (
  notification: DisplayNotification,
  operationMocks: Parameters<typeof renderWithApollo>[1] = {},
) => {
  let openReminder: ((n: DisplayNotification) => void) | undefined;
  renderWithApollo(
    <NotificationActionHandler>
      {props => {
        openReminder = props.openReminder;
        return <></>;
      }}
    </NotificationActionHandler>,
    operationMocks,
  );
  act(() => openReminder?.(notification));
  await drainTimers();
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  mockStockChecks = true;
});

describe('with stock checks off', () => {
  const mockNav = jest
    .requireMock('#hooks/navigation/useAppNavigation')
    .useAppNavigation();

  beforeEach(() => {
    mockStockChecks = false;
  });

  it('opens the one stack a reminder names', async () => {
    await open(reminder({ pantryItemId: 'milk' }));

    expect(mockNav.toPantryItemDetail).toHaveBeenCalledWith({
      itemId: 'milk',
    });
    expect(
      screen.queryByTestId(pantryTestIDs.stockCheckRow('milk')),
    ).toBeNull();
  });

  it('opens the pantry for a reminder naming several', async () => {
    await open(
      digest(
        { name: 'Chicken Breast', pantryItemId: 'chicken' },
        { name: 'Ground Beef', pantryItemId: 'beef' },
      ),
    );

    expect(mockNav.toPantryMain).toHaveBeenCalled();
  });
});

it('checks every stack a grouped reminder names', async () => {
  const stacks = recordMock(StockCheckOfStacksDocument, {
    data: {
      pantryItemsByIds: named(
        stack('chicken', 'Chicken Breast'),
        stack('beef', 'Ground Beef'),
      ),
    },
  });
  await open(
    digest(
      { name: 'Chicken Breast', pantryItemId: 'chicken' },
      { name: 'Ground Beef', pantryItemId: 'beef' },
    ),
    { operationMocks: [stacks.mock] },
  );

  expect(stacks.fired[0]).toMatchObject({ ids: ['chicken', 'beef'] });
  expect(
    screen.getByTestId(pantryTestIDs.stockCheckRow('chicken')),
  ).toBeTruthy();
  expect(screen.getByTestId(pantryTestIDs.stockCheckRow('beef'))).toBeTruthy();
});

describe('a stack the pantry holds', () => {
  it('is emptied when its reminder is answered Used up', async () => {
    const stacks = recordMock(StockCheckOfStacksDocument, {
      data: { pantryItemsByIds: named(stack('milk', 'Milk', 3)) },
    });
    const recorded = recordMock(RecordPantryStockCheckDocument, {
      data: { recordPantryStockCheck: null },
    });
    await open(reminder({ pantryItemId: 'milk' }), {
      operationMocks: [stacks.mock, recorded.mock],
    });

    fireEvent.press(
      screen.getByTestId(
        pantryTestIDs.stockCheckAnswer('milk', StockCheckAnswer.UsedUp),
      ),
    );
    fireEvent.press(screen.getByTestId(pantryTestIDs.stockCheckSave));
    await drainTimers();

    expect(inputOf(recorded.fired[0]!)).toMatchObject({
      pantryId: 'P1',
      entries: [
        { pantryItemId: 'milk', answer: 'USED_UP', expectedVersion: 3 },
      ],
    });
    expect(heldStack('milk')).toMatchObject({ quantity: 0 });
  });
});
