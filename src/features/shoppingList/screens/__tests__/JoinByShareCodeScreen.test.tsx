import { act, screen, userEvent } from '@testing-library/react-native';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  type AnswerOf,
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
  await user.press(screen.getByText('Join list'));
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
    expect(screen.getByText('Join list')).toBeVisible();
  });

  it('says joining needs an account without one, and keeps the link', () => {
    renderScreenOnDevice(
      JoinByShareCodeScreen,
      { name: 'JoinByShareCode', params: { shareCode: CODE } },
      { seed: [aDeviceProfile()] },
    );

    expect(screen.getByText(t('withoutAccount.joining'))).toBeVisible();
    expect(screen.queryByText('Join list')).toBeNull();
    expect(useStore.getState().pendingDeepLinkAction).toMatchObject({
      type: 'join_list',
      code: CODE,
    });
  });

  it.each<{
    what: string;
    refusal: AnswerOf<
      typeof JoinShoppingListByShareCodeDocument
    >['joinShoppingListByShareCode'];
    said: Parameters<typeof t>[0];
  }>([
    {
      what: 'the code may be invalid when no list has it',
      refusal: {
        __typename: 'NotFoundError',
        code: ErrorCode.NotFound,
        message: 'ShoppingList not found',
        resource: 'ShoppingList',
      },
      said: 'shoppingListScreens.joinFailed',
    },
    {
      what: 'an invitation to the list is waiting',
      refusal: {
        __typename: 'ConflictError',
        code: ErrorCode.Conflict,
        message: 'You already have a pending invitation to this shopping list',
      },
      said: 'shoppingListScreens.joinInvitePending',
    },
    {
      what: 'the person was taken off the list',
      refusal: {
        __typename: 'ForbiddenError',
        code: ErrorCode.Forbidden,
        message: 'You were removed from this shopping list',
      },
      said: 'shoppingListScreens.joinRemoved',
    },
    {
      what: 'the list is joined through its home',
      refusal: {
        __typename: 'ValidationError',
        code: ErrorCode.ValidationFailed,
        message: 'This list belongs to a home. Join the home to use it',
        issues: [{ path: 'shareCode' }],
      },
      said: 'shoppingListScreens.joinHomeList',
    },
  ])('says $what', async ({ refusal, said }) => {
    await join(
      new EdgeServer().answers(JoinShoppingListByShareCodeDocument, {
        joinShoppingListByShareCode: refusal,
      }),
    );

    expect(toastService.error).toHaveBeenCalledWith(t(said));
    expect(screen.getByText('Join list')).toBeVisible();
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
    expect(screen.queryByText('Join list')).toBeNull();
    expect(toastService.error).not.toHaveBeenCalled();
    expect(toastService.success).toHaveBeenCalledWith(
      expect.stringContaining('Party'),
    );
  });
});
