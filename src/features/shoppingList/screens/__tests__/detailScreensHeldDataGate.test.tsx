import { act, screen, userEvent } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { kitTestIDs } from '#components/testIDs';
import { deviceStore } from '#/test-utils/builders/deviceClient';
import { renderScreenOnDevice } from '#/test-utils/builders/renderOnDevice';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { shoppingListDetailScreens } from '../registration';

const t = translateIn('shoppingList');

const params = { listId: 'sl1' };
const lineParams = { ...params, itemId: 'l1' };

/** The screen on a device whose store failed to open at launch. */
const renderUnavailable = (
  name: keyof typeof shoppingListDetailScreens,
  routeParams: object = params,
) =>
  renderScreenOnDevice(
    shoppingListDetailScreens[name],
    { name, params: routeParams },
    { storeOpens: false },
  );

describe('a list screen opened where the device’s store did not open', () => {
  it.each([
    ['list settings', 'ListSettings', params],
    ['budget and prices', 'ListBudget', params],
    ['sharing', 'ShareList', params],
    ['a line’s edit form', 'EditItem', lineParams],
    ['a line’s detail', 'ItemDetail', lineParams],
    ['store mode', 'StoreMode', params],
  ] as const)('%s says storage is unavailable', (_name, name, routeParams) => {
    renderUnavailable(name, routeParams);

    expect(screen.getByTestId(kitTestIDs.stateUnavailable)).toBeOnTheScreen();
    expect(screen.getByText(t('dataState.unavailableTitle'))).toBeOnTheScreen();
    expect(screen.getByText(t('labels.resetDeviceData'))).toBeOnTheScreen();
  });

  it('keeps a line’s detail its own screen id', () => {
    renderUnavailable('ItemDetail', lineParams);

    expect(
      screen.getByTestId(shoppingListTestIDs.itemDetail),
    ).toBeOnTheScreen();
  });

  it('opens the store again on Try again', async () => {
    renderUnavailable('ListSettings');

    await userEvent.setup().press(screen.getByText(t('labels.tryAgain')));
    await act(async () => undefined);

    expect(
      screen.queryByTestId(kitTestIDs.stateUnavailable),
    ).not.toBeOnTheScreen();
    expect(deviceStore()).toEqual({ opens: 2, removed: 0 });
  });

  it('removes the store and opens it anew on Reset device data', async () => {
    renderUnavailable('ListSettings');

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
