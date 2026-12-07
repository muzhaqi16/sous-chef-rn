import type React from 'react';
import { act, screen, userEvent } from '@testing-library/react-native';
import { t } from '#i18n';
import { kitTestIDs } from '#components/testIDs';
import { deviceStore } from '#/test-utils/builders/deviceClient';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { AddEditItem } from '../AddEditItem';
import { ShoppingListItemDetail } from '../ItemDetail';
import { ListBudget } from '../ListBudget';
import { ListSettings } from '../ListSettings';
import { ShareList } from '../ShareList';
import { StoreMode } from '../StoreMode';

jest.mock('#hooks/navigation/useAppNavigation');

/** The screen on a device whose store failed to open at launch. */
const renderUnavailable = (element: React.ReactElement) =>
  renderOnDevice(element, { storeOpens: false });

const params = { listId: 'sl1' };

describe('a list screen opened where the device’s store did not open', () => {
  it.each([
    ['list settings', () => <ListSettings route={{ params }} />],
    ['budget and prices', () => <ListBudget route={{ params }} />],
    ['sharing', () => <ShareList route={{ params }} />],
    [
      'a line’s edit form',
      () => <AddEditItem route={{ params: { ...params, itemId: 'l1' } }} />,
    ],
    [
      'a line’s detail',
      () => (
        <ShoppingListItemDetail
          route={{ params: { ...params, itemId: 'l1' } }}
        />
      ),
    ],
    ['store mode', () => <StoreMode route={{ params }} />],
  ])('%s says storage is unavailable', (_name, element) => {
    renderUnavailable(element());

    expect(screen.getByTestId(kitTestIDs.stateUnavailable)).toBeOnTheScreen();
    expect(screen.getByText(t('dataState.unavailableTitle'))).toBeOnTheScreen();
    expect(screen.getByText(t('labels.resetDeviceData'))).toBeOnTheScreen();
  });

  it('keeps a line’s detail its own screen id', () => {
    renderUnavailable(
      <ShoppingListItemDetail
        route={{ params: { ...params, itemId: 'l1' } }}
      />,
    );

    expect(
      screen.getByTestId(shoppingListTestIDs.itemDetail),
    ).toBeOnTheScreen();
  });

  it('opens the store again on Try again', async () => {
    renderUnavailable(<ListSettings route={{ params }} />);

    await userEvent.setup().press(screen.getByText(t('labels.tryAgain')));
    await act(async () => undefined);

    expect(
      screen.queryByTestId(kitTestIDs.stateUnavailable),
    ).not.toBeOnTheScreen();
    expect(deviceStore()).toEqual({ opens: 2, removed: 0 });
  });

  it('removes the store and opens it anew on Reset device data', async () => {
    renderUnavailable(<ListSettings route={{ params }} />);

    await userEvent
      .setup()
      .press(screen.getByText(t('labels.resetDeviceData')));
    await act(async () => undefined);

    expect(
      screen.queryByTestId(kitTestIDs.stateUnavailable),
    ).not.toBeOnTheScreen();
    expect(deviceStore()).toEqual({ opens: 2, removed: 1 });
  });
});
