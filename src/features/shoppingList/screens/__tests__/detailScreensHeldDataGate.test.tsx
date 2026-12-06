import type React from 'react';
import { screen } from '@testing-library/react-native';
import { t } from '#i18n';
import { kitTestIDs } from '#components/testIDs';
import { makeCache } from '#apollo/cache';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { requirePlatform } from '#platform/install';
import { endReplicaProcess, restoreReplica } from '#replica/localReplica';
import { showReplicaIn } from '#apollo/pendingWrites/pendingWrites';
import { renderWithApollo } from '#/test-utils/apolloMockProvider';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { AddEditItem } from '../AddEditItem';
import { ShoppingListItemDetail } from '../ItemDetail';
import { ListBudget } from '../ListBudget';
import { ListSettings } from '../ListSettings';
import { ShareList } from '../ShareList';
import { StoreMode } from '../StoreMode';

jest.mock('#hooks/navigation/useAppNavigation');

/** Launch's restore, its open failing once, then the screen. */
function renderUnavailable(element: React.ReactElement): void {
  jest
    .spyOn(requirePlatform('rowDatabase'), 'open')
    .mockImplementationOnce(() => {
      throw new Error('disk I/O error');
    });
  const cache = makeCache();
  restoreReplica(REPLICA_SCOPES, ROW_MUTATORS, showReplicaIn(cache));
  renderWithApollo(element, { cache, operationMocks: [] });
}

const params = { listId: 'sl1' };

describe('a list screen opened where the device’s store did not open', () => {
  afterEach(() => {
    // Unmounted first: ending the process clears the failure, and the gate
    // would mount the screen after the test.
    screen.unmount();
    endReplicaProcess();
    jest.restoreAllMocks();
  });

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

    expect(screen.getByTestId(kitTestIDs.stateUnavailable)).toBeTruthy();
    expect(screen.getByText(t('dataState.unavailableTitle'))).toBeTruthy();
    expect(screen.getByText(t('labels.resetDeviceData'))).toBeTruthy();
  });

  it('keeps a line’s detail its own screen id', () => {
    renderUnavailable(
      <ShoppingListItemDetail
        route={{ params: { ...params, itemId: 'l1' } }}
      />,
    );

    expect(screen.getByTestId(shoppingListTestIDs.itemDetail)).toBeTruthy();
  });
});
