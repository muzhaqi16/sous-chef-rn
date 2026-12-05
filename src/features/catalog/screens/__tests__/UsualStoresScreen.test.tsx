import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { useStore } from '#store';
import { toastService } from '#services/toastService';
import { recordMock, renderWithApollo } from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import {
  holdStoreScopes,
  landStores,
  namedStore,
  signInStoreOwner,
  usualStoreRow,
} from '#/test-utils/fixtures/storeFixtures';
import type { UsualStore_RowFragment } from '#entities/store/store.generated';
import { UsualStoreSource } from '#graphql/generated/schemaTypes';
import {
  AddUsualStoreDocument,
  RemoveUsualStoreDocument,
  UpdateUsualStoreDocument,
} from '#features/catalog/hooks/useUsualStoreWrites.generated';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { UsualStoresScreen } from '../UsualStoresScreen';

jest.mock('#hooks/navigation/useAppNavigation');
jest.mock('#hooks/performance/useScreenTransition');

const mockSuccess = toastService.success as jest.Mock;

const entry = (
  storeId: string,
  name: string,
  over: Parameters<typeof usualStoreRow>[1] = {},
) =>
  usualStoreRow(namedStore(storeId, name), {
    addedVia: UsualStoreSource.Receipt,
    lastUsedAt: '2026-10-20T12:00:00.000Z',
    ...over,
  });

const banksville = entry('s1', 'Giant Eagle Banksville');
const marketDistrict = entry('s2', 'Giant Eagle Market District', {
  lastUsedAt: '2026-10-10T12:00:00.000Z',
});

/** An answer's list, as the API states it: every row whole. */
const listed = (...rows: ReturnType<typeof entry>[]) =>
  rows.map(
    (row): UsualStore_RowFragment => ({
      __typename: 'UsualStore',
      ...row,
    }),
  );

const route = {
  key: 'UsualStores',
  name: 'UsualStores' as const,
  params: { homeId: 'home-1' },
};

/** The screen over the household's held usual stores, its scope read in full. */
const renderScreen = (
  mocks: ReturnType<typeof recordMock>['mock'][],
  held: ReturnType<typeof entry>[] = [banksville, marketDistrict],
) => {
  landStores({ usualStores: held });
  holdStoreScopes();
  return renderWithApollo(<UsualStoresScreen route={route} />, {
    operationMocks: mocks,
  });
};

const rowOf = (name: string) => screen.getByLabelText(new RegExp(`^${name}`));

const pinOf = (key: string) =>
  screen.getByTestId(catalogTestIDs.usualStorePin(key));

beforeEach(() => {
  jest.useFakeTimers();
  // The 90-day window reads the clock: the fixtures' uses are weeks before it.
  jest.setSystemTime(new Date('2026-11-02T12:00:00.000Z'));
  jest.clearAllMocks();
  openReplicaForSeeds();
  signInStoreOwner();
});

afterEach(() => {
  jest.useRealTimers();
  dropReplicaForSeeds();
});

describe('UsualStoresScreen', () => {
  it('shows a store another member added once the feed lands it', async () => {
    renderScreen([]);
    await drainTimers();
    expect(screen.getByText('Giant Eagle Banksville')).toBeTruthy();

    act(() => {
      landStores({
        usualStores: [
          entry('s3', 'ALDI Wilkinsburg', {
            addedVia: UsualStoreSource.Picked,
          }),
        ],
      });
    });

    expect(screen.getByText('ALDI Wilkinsburg')).toBeTruthy();
    expect(screen.getByText(/Added by your household/)).toBeTruthy();
  });

  it('says how each store came and when it was last used', async () => {
    renderScreen([], [banksville]);

    await drainTimers();
    expect(screen.getByText('From a receipt · Last used Oct 20')).toBeTruthy();
  });

  it('marks a store unused for 90 days as not compared', async () => {
    renderScreen(
      [],
      [
        entry('s1', 'Giant Eagle Banksville', {
          lastUsedAt: '2026-07-01T12:00:00.000Z',
        }),
      ],
    );

    await drainTimers();
    expect(screen.getByText('Not compared: unused for 90 days')).toBeTruthy();
  });

  it('shows a pin at once', async () => {
    const pin = recordMock(UpdateUsualStoreDocument, {
      data: {
        updateUsualStore: {
          __typename: 'UpdateUsualStorePayload',
          usualStores: listed({ ...marketDistrict, pinned: true }, banksville),
        },
      },
    });
    renderScreen([pin.mock]);
    await drainTimers();
    expect(screen.getByText('Giant Eagle Market District')).toBeTruthy();

    fireEvent.press(pinOf('store:s2'));

    expect(screen.getByText('Pinned')).toBeTruthy();
    await drainTimers();
    expect(screen.getByText('Pinned')).toBeTruthy();
    expect(pin.fired).toEqual([
      { input: { homeId: 'home-1', target: { storeId: 's2' }, pinned: true } },
    ]);
  });

  it('keeps a pin while the feed lands the store as it was, and one more tap unpins it', async () => {
    const pinTo = (pinned: boolean) =>
      recordMock(UpdateUsualStoreDocument, {
        match: vars => (vars.input as { pinned?: boolean }).pinned === pinned,
        held: pinned,
        data: {
          updateUsualStore: {
            __typename: 'UpdateUsualStorePayload',
            usualStores: listed({ ...marketDistrict, pinned }, banksville),
          },
        },
      });
    const pin = pinTo(true);
    const unpin = pinTo(false);
    renderScreen([pin.mock, unpin.mock]);
    await drainTimers();

    fireEvent.press(pinOf('store:s2'));
    await drainTimers();
    expect(screen.getByText('Pinned')).toBeTruthy();

    // The feed reads the store from before the pin reached the server.
    act(() => {
      landStores({ usualStores: [marketDistrict] });
    });
    expect(screen.getByText('Pinned')).toBeTruthy();

    await act(async () => {
      pin.release();
    });
    await drainTimers();
    expect(screen.getByText('Pinned')).toBeTruthy();

    fireEvent.press(pinOf('store:s2'));
    await drainTimers();
    expect(screen.queryByText('Pinned')).toBeNull();
    expect(pin.fired).toHaveLength(1);
    expect(unpin.fired).toEqual([
      { input: { homeId: 'home-1', target: { storeId: 's2' }, pinned: false } },
    ]);
  });

  it('removes a store, and Undo brings it back', async () => {
    const remove = recordMock(RemoveUsualStoreDocument, {
      data: {
        removeUsualStore: {
          __typename: 'RemoveUsualStorePayload',
          usualStores: [{ __typename: 'UsualStore', id: banksville.id }],
        },
      },
    });
    const add = recordMock(AddUsualStoreDocument, {
      data: {
        addUsualStore: {
          __typename: 'AddUsualStorePayload',
          usualStores: listed(banksville, marketDistrict),
        },
      },
    });
    renderScreen([remove.mock, add.mock]);
    await drainTimers();
    expect(screen.getByText('Giant Eagle Market District')).toBeTruthy();

    fireEvent(rowOf('Giant Eagle Market District'), 'accessibilityAction', {
      nativeEvent: { actionName: 'remove' },
    });

    await drainTimers();
    expect(screen.queryByText('Giant Eagle Market District')).toBeNull();
    expect(mockSuccess).toHaveBeenCalledWith(
      'Removed Giant Eagle Market District',
      expect.objectContaining({
        action: expect.objectContaining({ label: 'Undo' }),
      }),
    );

    act(() => {
      mockSuccess.mock.calls[0][1].action.onPress();
    });

    await drainTimers();
    expect(screen.getByText('Giant Eagle Market District')).toBeTruthy();
    expect(add.fired).toEqual([
      { input: { homeId: 'home-1', target: { storeId: 's2' } } },
    ]);
  });

  it('shows the held stores offline', async () => {
    useStore.setState({ isOnline: false });
    renderScreen([]);

    await drainTimers();
    expect(screen.getByText('Giant Eagle Banksville')).toBeTruthy();
    expect(screen.getByText('Giant Eagle Market District')).toBeTruthy();
    useStore.setState({ isOnline: true });
  });

  it('says where stores come from while there are none', async () => {
    renderScreen([], []);

    await drainTimers();
    expect(screen.getByText('No stores yet')).toBeTruthy();
    expect(
      screen.getByText(
        "Stores show here once you scan a receipt, shop in store mode or set a list's store.",
      ),
    ).toBeTruthy();
  });
});
