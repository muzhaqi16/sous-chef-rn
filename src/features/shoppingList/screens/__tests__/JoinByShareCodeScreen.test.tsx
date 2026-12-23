import { act, screen, userEvent } from '@testing-library/react-native';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  EdgeServer,
  renderScreenOnDevice,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { JoinShoppingListByShareCodeDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { JoinByShareCodeScreen } from '../JoinByShareCodeScreen';

const t = translateIn('shoppingList');

const CODE = 'ABC123';

/**
 * Signed in, opened over the app's tabs, presses Join on the code `params`
 * carries.
 */
const pressJoin = async (
  server: EdgeServer,
  params: { shareCode?: string },
) => {
  const user = userEvent.setup();
  renderScreenOnDevice(
    JoinByShareCodeScreen,
    { name: 'JoinByShareCode', params },
    {
      from: { name: 'Home' },
      seed: [
        anAccount({ id: 'user-1' }),
        aShoppingList({ id: 'list-9', name: 'Party' }),
      ],
      link: server.link,
    },
  );
  await user.press(screen.getByText('Join List'));
  await act(async () => undefined);
};

/** Presses Join on the link's code, and waits for `server`'s answer to land. */
const join = async (server: EdgeServer) => {
  await pressJoin(server, { shareCode: CODE });
  await server.answered(JoinShoppingListByShareCodeDocument);
  await act(async () => undefined);
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('JoinByShareCodeScreen', () => {
  it('tells a throttled join how long to wait, not that the code is bad', async () => {
    const server = new EdgeServer().fails(
      JoinShoppingListByShareCodeDocument,
      aRefusal('OPERATION_RATE_LIMITED', { retryAfter: 600 }),
    );

    await join(server);

    expect(toastService.error).toHaveBeenCalledWith(
      'Too many requests. Please try again in 10 minutes.',
    );
    expect(server.requestsFor(JoinShoppingListByShareCodeDocument)).toEqual([
      { input: { shareCode: CODE } },
    ]);
    expect(screen.getByText('Join List')).toBeVisible();
  });

  it('says joining needs an account without one, and keeps the link', () => {
    renderScreenOnDevice(
      JoinByShareCodeScreen,
      { name: 'JoinByShareCode', params: { shareCode: CODE } },
      { seed: [aDeviceProfile()] },
    );

    expect(screen.getByText(t('withoutAccount.joining'))).toBeVisible();
    expect(screen.queryByText('Join List')).toBeNull();
    expect(useStore.getState().pendingDeepLinkAction).toMatchObject({
      type: 'join_list',
      code: CODE,
    });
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
    expect(screen.getByText('Join List')).toBeVisible();
  });

  it('asks for a code on the field when Join is pressed without one', async () => {
    const server = new EdgeServer();

    await pressJoin(server, {});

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
    expect(
      screen.getByText(standInText('Home', { screen: 'ShoppingList' })),
    ).toBeVisible();
    expect(screen.queryByText('Join List')).toBeNull();
    expect(toastService.error).not.toHaveBeenCalled();
    expect(toastService.success).toHaveBeenCalledWith(
      expect.stringContaining('Party'),
    );
  });
});
