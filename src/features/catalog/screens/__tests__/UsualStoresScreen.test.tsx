import React from 'react';
import type { DocumentNode } from 'graphql';
import { act, fireEvent, screen } from '@testing-library/react-native';
import type { OperationVariables } from '@apollo/client';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import {
  aUsualStore,
  usualStoreAnswer,
  type UsualStoreSeed,
} from '#/test-utils/builders/store';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { isRecord } from '#utils/isRecord';
import {
  AddUsualStoreDocument,
  RemoveUsualStoreDocument,
  UpdateUsualStoreDocument,
} from '#features/catalog/hooks/useUsualStoreWrites.generated';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { UsualStoresScreen } from '../UsualStoresScreen';

jest.mock('#hooks/navigation/useAppNavigation');
jest.mock('#hooks/performance/useScreenTransition');

const BANKSVILLE: UsualStoreSeed = {
  store: { id: 's1', name: 'Giant Eagle Banksville' },
  addedVia: 'RECEIPT',
  lastUsedAt: '2026-10-20T12:00:00.000Z',
};
const MARKET_DISTRICT: UsualStoreSeed = {
  store: { id: 's2', name: 'Giant Eagle Market District' },
  addedVia: 'RECEIPT',
  lastUsedAt: '2026-10-10T12:00:00.000Z',
};

const route = {
  key: 'UsualStores',
  name: 'UsualStores' as const,
  params: { homeId: 'home-1' },
};

/** The screen over the household's usual stores, its scope read in full. */
const renderScreen = (
  server = new EdgeServer(),
  held: UsualStoreSeed[] = [BANKSVILLE, MARKET_DISTRICT],
) =>
  renderOnDevice(<UsualStoresScreen route={route} />, {
    seed: [
      anAccount({ id: 'user-1' }),
      aHome({ id: 'home-1' }),
      ...held.map(aUsualStore),
    ],
    link: server.link,
  });

const pinnedIn = ({ input }: OperationVariables) =>
  isRecord(input) && input.isPinned === true;

const pinOf = (key: string) =>
  screen.getByTestId(catalogTestIDs.usualStorePin(key));

const sent = (server: EdgeServer, document: DocumentNode) =>
  server.requestsFor(document).map(({ input }) => input);

beforeEach(() => {
  jest.clearAllMocks();
  // Only the clock, for the 90-day window: the stores' uses are weeks before it.
  jest.useFakeTimers({
    now: new Date('2026-11-02T12:00:00.000Z'),
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  });
});

afterEach(() => {
  jest.useRealTimers();
  useStore.setState({ isOnline: true });
});

describe('UsualStoresScreen', () => {
  it('shows a store another member added once the feed lands it', () => {
    renderScreen();
    expect(screen.getByText('Giant Eagle Banksville')).toBeTruthy();

    act(() => {
      seedDevice(
        aUsualStore({
          store: { id: 's3', name: 'ALDI Wilkinsburg' },
          lastUsedAt: '2026-10-29T12:00:00.000Z',
        }),
      );
    });

    expect(screen.getByText('ALDI Wilkinsburg')).toBeTruthy();
    expect(screen.getByText(/Added by your household/)).toBeTruthy();
  });

  it('says how each store came and when it was last used', () => {
    renderScreen(new EdgeServer(), [BANKSVILLE]);

    expect(screen.getByText('From a receipt · Last used Oct 20')).toBeTruthy();
  });

  it('marks a store unused for 90 days as not compared', () => {
    renderScreen(new EdgeServer(), [
      { ...BANKSVILLE, lastUsedAt: '2026-07-01T12:00:00.000Z' },
    ]);

    expect(screen.getByText('Not compared: unused for 90 days')).toBeTruthy();
  });

  it('shows a pin at once, and sends it for the household', async () => {
    const server = new EdgeServer().holds(UpdateUsualStoreDocument);
    renderScreen(server);

    fireEvent.press(pinOf('store:s2'));

    expect(screen.getByText('Pinned')).toBeTruthy();
    await server.receives(UpdateUsualStoreDocument);
    expect(sent(server, UpdateUsualStoreDocument)).toEqual([
      { homeId: 'home-1', target: { storeId: 's2' }, isPinned: true },
    ]);
  });

  it('keeps a pin while the feed lands the store as it was, and one more tap unpins it', async () => {
    const server = new EdgeServer()
      .answersFrom(UpdateUsualStoreDocument, variables => ({
        updateUsualStore: {
          __typename: 'UpdateUsualStorePayload',
          usualStores: [
            usualStoreAnswer({
              ...MARKET_DISTRICT,
              isPinned: pinnedIn(variables),
            }),
            usualStoreAnswer(BANKSVILLE),
          ],
        },
      }))
      .holds(UpdateUsualStoreDocument, { times: 1 });
    renderScreen(server);

    fireEvent.press(pinOf('store:s2'));
    await server.receives(UpdateUsualStoreDocument);
    expect(screen.getByText('Pinned')).toBeTruthy();

    // The feed reads the store from before the pin reached the server.
    act(() => {
      seedDevice(aUsualStore(MARKET_DISTRICT));
    });
    expect(screen.getByText('Pinned')).toBeTruthy();

    await server.release(UpdateUsualStoreDocument);
    expect(screen.getByText('Pinned')).toBeTruthy();

    fireEvent.press(pinOf('store:s2'));
    await server.answered(UpdateUsualStoreDocument, 2);
    expect(screen.queryByText('Pinned')).toBeNull();
    expect(sent(server, UpdateUsualStoreDocument)).toEqual([
      { homeId: 'home-1', target: { storeId: 's2' }, isPinned: true },
      { homeId: 'home-1', target: { storeId: 's2' }, isPinned: false },
    ]);
  });

  it('removes a store, and Undo brings it back', async () => {
    const server = new EdgeServer()
      .answers(RemoveUsualStoreDocument, {
        removeUsualStore: {
          __typename: 'RemoveUsualStorePayload',
          usualStores: [{ id: usualStoreAnswer(BANKSVILLE).id }],
        },
      })
      .answers(AddUsualStoreDocument, {
        addUsualStore: {
          __typename: 'AddUsualStorePayload',
          usualStores: [
            usualStoreAnswer(BANKSVILLE),
            usualStoreAnswer(MARKET_DISTRICT),
          ],
        },
      });
    renderScreen(server);

    fireEvent(
      screen.getByLabelText(/^Giant Eagle Market District/),
      'accessibilityAction',
      { nativeEvent: { actionName: 'remove' } },
    );
    await server.answered(RemoveUsualStoreDocument);

    expect(screen.queryByText('Giant Eagle Market District')).toBeNull();
    const [toast] = jest.mocked(toastService.success).mock.calls;
    expect(toast?.[0]).toBe('Removed Giant Eagle Market District');
    expect(toast?.[1]?.action?.label).toBe('Undo');

    act(() => {
      toast?.[1]?.action?.onPress();
    });
    await server.answered(AddUsualStoreDocument);

    expect(screen.getByText('Giant Eagle Market District')).toBeTruthy();
    expect(sent(server, AddUsualStoreDocument)).toEqual([
      { homeId: 'home-1', target: { storeId: 's2' } },
    ]);
  });

  it('shows the held stores offline', () => {
    useStore.setState({ isOnline: false });
    renderScreen();

    expect(screen.getByText('Giant Eagle Banksville')).toBeTruthy();
    expect(screen.getByText('Giant Eagle Market District')).toBeTruthy();
  });

  it('says where stores come from while there are none', () => {
    renderScreen(new EdgeServer(), []);

    expect(screen.getByText('No stores yet')).toBeTruthy();
    expect(
      screen.getByText(
        "Stores show here once you scan a receipt, shop in store mode or set a list's store.",
      ),
    ).toBeTruthy();
  });
});
