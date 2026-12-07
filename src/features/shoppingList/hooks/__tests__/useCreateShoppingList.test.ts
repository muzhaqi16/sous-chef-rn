import { act } from '@testing-library/react-native';
import { ApolloLink } from '@apollo/client';
import { Observable } from 'rxjs';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { CreateShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { t } from '#i18n';
import { useShoppingListsLite } from '../useShoppingListsLite';
import { useCreateShoppingList } from '../useCreateShoppingList';

const FALLBACK = 'Failed to create list';
// The server's id validator: cuid2, or a legacy cuid v1 / 24-char hex.
const CUID = /^(?:[a-z][0-9a-z]{23,31}|[0-9a-fA-F]{24})$/;

/** The create, beside the lists the person sees. */
const useCreating = () => ({
  ...useCreateShoppingList(FALLBACK),
  lists: useShoppingListsLite().lists.map(list => list.name),
});

const create = (
  result: { current: ReturnType<typeof useCreating> },
  name = 'Weekly',
) => act(() => result.current.createShoppingList({ name }));

/** A link whose every request fails with `error` before reaching the server. */
const failingWith = (error: Error) =>
  new ApolloLink(
    () =>
      new Observable(observer => {
        observer.error(error);
      }),
  );

describe('useCreateShoppingList', () => {
  it("sends a minted id and returns the server's list", async () => {
    const server = new EdgeServer().answers(CreateShoppingListDocument, {
      createShoppingList: {
        __typename: 'CreateShoppingListPayload',
        shoppingList: { id: 'srv-echo', name: 'Weekly' },
        itemResults: [],
      },
    });
    const { result } = renderHookOnDevice(useCreating, {
      seed: [anAccount({ id: 'u1' })],
      link: server.link,
    });

    const outcome = await create(result);

    expect(server.requestsFor(CreateShoppingListDocument)).toMatchObject([
      { input: { id: expect.stringMatching(CUID), name: 'Weekly' } },
    ]);
    expect(outcome).toMatchObject({
      status: 'created',
      shoppingList: { id: 'srv-echo', name: 'Weekly' },
    });
  });

  it('shows nothing ahead of the answer with no one signed in, and fails', async () => {
    const server = new EdgeServer().answers(CreateShoppingListDocument, {
      createShoppingList: null,
    });
    const { result } = renderHookOnDevice(useCreating, { link: server.link });

    const outcome = await create(result);

    expect(result.current.lists).toEqual([]);
    expect(outcome).toEqual({ status: 'failed', body: FALLBACK });
  });

  it.each<[string, Error, () => string]>([
    [
      'the request never reaches the server',
      new Error('network down'),
      () => FALLBACK,
    ],
    [
      'the server turns it away for a while',
      Object.assign(new Error('rate limited'), {
        errors: [
          {
            message: 'Too many requests',
            extensions: { code: 'OPERATION_RATE_LIMITED', retryAfter: 600 },
          },
        ],
      }),
      () => t('errors.rateLimitMinutes', { count: 10 }),
    ],
  ])(
    'leaves nothing, in the copy that says why, when %s',
    async (_label, error, said) => {
      const { result } = renderHookOnDevice(useCreating, {
        seed: [anAccount({ id: 'u1' })],
        link: failingWith(error),
      });

      const outcome = await create(result);

      expect(outcome).toEqual({ status: 'failed', body: said() });
      expect(result.current.lists).toEqual([]);
    },
  );
});
