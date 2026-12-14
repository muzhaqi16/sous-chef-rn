import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { anAccount } from '#/test-utils/builders/account';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { drainTimers } from '#/test-utils/drainTimers';
import { JoinShoppingListByShareCodeDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { JoinByShareCodeScreen } from '../JoinByShareCodeScreen';

jest.mock('#hooks/navigation/useAppNavigation');

const CODE = 'ABC123';
const route = {
  key: 'JoinByShareCode-1',
  name: 'JoinByShareCode',
  params: { shareCode: CODE },
};
const navigation = jest.mocked(useAppNavigation)();

/** Signed in, presses Join on the code `params` carries, answered by `server`. */
const join = async (
  server: EdgeServer,
  params: { shareCode?: string } = route.params,
) => {
  const user = userEvent.setup();
  renderOnDevice(<JoinByShareCodeScreen route={{ ...route, params }} />, {
    seed: [
      anAccount({ id: 'user-1' }),
      aShoppingList({ id: 'list-9', name: 'Party' }),
    ],
    link: server.link,
  });
  await user.press(screen.getByText('Join List'));
  await drainTimers();
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('JoinByShareCodeScreen', () => {
  it('tells a throttled join how long to wait, not that the code is bad', async () => {
    const server = new EdgeServer().fails(JoinShoppingListByShareCodeDocument, [
      {
        message: 'Too many requests',
        extensions: { code: 'OPERATION_RATE_LIMITED', retryAfter: 600 },
      },
    ]);

    await join(server);

    expect(toastService.error).toHaveBeenCalledWith(
      'Too many requests. Please try again in 10 minutes.',
    );
    expect(server.requestsFor(JoinShoppingListByShareCodeDocument)).toEqual([
      { input: { shareCode: CODE } },
    ]);
    expect(navigation.goBack).not.toHaveBeenCalled();
  });

  it('says the code may be invalid when no list has it', async () => {
    await join(
      new EdgeServer().answers(JoinShoppingListByShareCodeDocument, {
        joinShoppingListByShareCode: {
          __typename: 'NotFoundError',
          code: ErrorCode.NotFound,
          message: 'ShoppingList not found',
          resource: 'ShoppingList',
        },
      }),
    );

    expect(toastService.error).toHaveBeenCalledWith(
      'Failed to join list. The code may be invalid or expired.',
    );
    expect(navigation.toShoppingListMain).not.toHaveBeenCalled();
  });

  it('asks for a code on the field when Join is pressed without one', async () => {
    const server = new EdgeServer();

    await join(server, {});

    expect(screen.getByText('Please enter a share code')).toBeOnTheScreen();
    expect(toastService.error).not.toHaveBeenCalled();
    expect(server.requestsFor(JoinShoppingListByShareCodeDocument)).toEqual([]);
  });

  it('opens the joined list and names it from its row', async () => {
    await join(
      new EdgeServer().answers(JoinShoppingListByShareCodeDocument, {
        joinShoppingListByShareCode: {
          __typename: 'JoinShoppingListByShareCodePayload',
          shoppingList: { id: 'list-9' },
        },
      }),
    );

    expect(useStore.getState().selectedShoppingListId).toBe('list-9');
    expect(navigation.toShoppingListMain).toHaveBeenCalled();
    expect(navigation.goBack).toHaveBeenCalled();
    expect(toastService.error).not.toHaveBeenCalled();
    expect(toastService.success).toHaveBeenCalledWith(
      expect.stringContaining('Party'),
    );
  });
});
