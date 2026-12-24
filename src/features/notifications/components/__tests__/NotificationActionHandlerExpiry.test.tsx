import React from 'react';
import { act, screen } from '@testing-library/react-native';
import { aHome } from '#/test-utils/builders/home';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { StockCheckOfStacksDocument } from '#features/pantry/hooks/useStockCheck.generated';
import { pantryTestIDs } from '#features/pantry/testIDs';
import type { Notification } from '#features/notifications/domain/notification';
import { NotificationActionHandler } from '../NotificationActionHandler';

const reminder = (overrides: Partial<Notification>): Notification => ({
  id: 'n1',
  type: 'EXPIRY_REMINDER',
  isAuthoredContent: false,
  notificationCategory: 'PANTRY',
  priority: 'NORMAL',
  data: {
    kind: 'expiryReminder',
    itemName: 'Milk',
    daysUntilExpiry: 2,
    expiresOn: '2026-11-16',
    isMultiBatch: false,
    batchOpenedAt: null,
    batchAddedAt: null,
  },
  isTest: false,
  details: null,
  title: null,
  message: null,
  sourceId: null,
  pantryItemId: null,
  sentAt: '2026-11-14T08:00:00Z',
  isRead: true,
  action: 'VIEW_EXPIRING_ITEMS',
  ...overrides,
});

const chickenAndBeef = reminder({
  data: {
    kind: 'expiryDigest',
    itemCount: 2,
    items: [
      {
        name: 'Chicken Breast',
        pantryItemId: 'chicken',
        expiryKind: null,
        isFrozen: null,
      },
      {
        name: 'Ground Beef',
        pantryItemId: 'beef',
        expiryKind: null,
        isFrozen: null,
      },
    ],
  },
});

/**
 * The handler over a pantry holding chicken and beef, opening `notification`
 * the way a tap does.
 */
const open = async (
  notification: Notification,
  { stockChecks = true, server = new EdgeServer() } = {},
) => {
  let actOn: (tapped: Notification) => void = () => undefined;
  renderOnDevice(
    <NotificationActionHandler>
      {props => {
        actOn = props.handleNotificationAction;
        return <></>;
      }}
    </NotificationActionHandler>,
    {
      seed: [
        aHome({ id: 'H1', pantries: ['P1'] }),
        aPantry({
          id: 'P1',
          homeId: 'H1',
          selected: true,
          items: [
            aPantryItem({ id: 'chicken', name: 'Chicken Breast' }),
            aPantryItem({ id: 'beef', name: 'Ground Beef' }),
          ],
        }),
      ],
      screens: { PantryItemDetail: standIn, Home: standIn },
      link: server.link,
      buildFlags: { pantryTrackingFoundation: stockChecks },
    },
  );
  await act(async () => {
    actOn(notification);
  });
  return server;
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('with stock checks off', () => {
  it('opens the one stack a reminder names', async () => {
    await open(reminder({ pantryItemId: 'milk' }), { stockChecks: false });

    expect(
      screen.getByText(standInText('PantryItemDetail', { itemId: 'milk' })),
    ).toBeVisible();
    expect(
      screen.queryByTestId(pantryTestIDs.stockCheckRow('milk'), {
        includeHiddenElements: true,
      }),
    ).toBeNull();
  });

  it('opens the pantry for a reminder naming several', async () => {
    await open(chickenAndBeef, { stockChecks: false });

    expect(
      screen.getByText(standInText('Home', { screen: 'Pantry' })),
    ).toBeVisible();
  });
});

it('checks every stack a grouped reminder names', async () => {
  const server = new EdgeServer().answers(StockCheckOfStacksDocument, {
    pantryItemsByIds: [
      { id: 'chicken', version: 1 },
      { id: 'beef', version: 1 },
    ],
  });

  await open(chickenAndBeef, { server });
  await server.answered(StockCheckOfStacksDocument);

  expect(server.requestsFor(StockCheckOfStacksDocument)[0]).toMatchObject({
    ids: ['chicken', 'beef'],
  });
  expect(
    screen.getByTestId(pantryTestIDs.stockCheckRow('chicken')),
  ).toBeTruthy();
  expect(screen.getByTestId(pantryTestIDs.stockCheckRow('beef'))).toBeTruthy();
});
