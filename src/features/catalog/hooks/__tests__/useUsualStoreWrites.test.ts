import { act } from '@testing-library/react-native';
import type { DocumentNode } from 'graphql';
import type { OperationVariables } from '@apollo/client';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { theReference } from '#/test-utils/builders/reference';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import {
  aStore,
  aUsualStore,
  usualStoreAnswer,
  type UsualStoreSeed,
} from '#/test-utils/builders/store';
import { settledInAct } from '#/test-utils/settledInAct';
import { storeChoiceName, type StoreChoice } from '#domain/stores';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { isRecord } from '#utils/isRecord';
import { ListSavingsDocument } from '#features/shoppingList/hooks/useListSavings.generated';
import { useListSavings } from '#features/shoppingList/hooks/useListSavings';
import {
  AddUsualStoreDocument,
  RemoveUsualStoreDocument,
  UpdateUsualStoreDocument,
} from '../useUsualStoreWrites.generated';
import { useUsualStores } from '../useUsualStores';
import { useUsualStoreWrites } from '../useUsualStoreWrites';

const t = translateIn('catalog');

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

const banksville: StoreChoice = {
  store: { id: 's1', name: 'Giant Eagle Banksville' },
};
const marketDistrict: StoreChoice = {
  store: { id: 's2', name: 'Giant Eagle Market District' },
};

/** The person in `home-1`, which keeps both Giant Eagles. */
const household = (...more: Seed[]): Seed[] => [
  anAccount({ id: 'user-1' }),
  aHome({ id: 'home-1' }),
  aUsualStore(BANKSVILLE),
  aUsualStore(MARKET_DISTRICT),
  ...more,
];

const renderWrites = (server: EdgeServer, seed = household()) =>
  renderHookOnDevice(
    () => ({
      read: useUsualStores('home-1'),
      writes: useUsualStoreWrites('home-1'),
    }),
    { seed, link: server.link },
  ).result;

type Result = ReturnType<typeof renderWrites>;

/** An answer's list, as the API states it: every row whole. */
const listed = (...rows: UsualStoreSeed[]) => rows.map(usualStoreAnswer);

/** A server answering each pin with `rowsFor` its variables, the owner's list. */
const pinsAnswering = (
  rowsFor: (variables: OperationVariables) => UsualStoreSeed[],
  server = new EdgeServer(),
) =>
  server.answersFrom(UpdateUsualStoreDocument, variables => ({
    updateUsualStore: {
      __typename: 'UpdateUsualStorePayload',
      usualStores: listed(...rowsFor(variables)),
    },
  }));

const pinnedIn = ({ input }: OperationVariables) =>
  isRecord(input) && input.isPinned === true;

const names = (result: Result) =>
  result.current.read.stores?.map(row => storeChoiceName(row.choice, t));

const rowFor = (result: Result, key: string) =>
  result.current.read.stores?.find(row => row.key === key);

const sent = (server: EdgeServer, document: DocumentNode) =>
  server.requestsFor(document).map(({ input }) => input);

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useUsualStoreWrites', () => {
  // "Could you save?" compares the list at these stores.
  it('sends a second tap only once the first has answered, so they land in order', async () => {
    const server = pinsAnswering(variables => [
      { ...BANKSVILLE, isPinned: pinnedIn(variables) },
      MARKET_DISTRICT,
    ]).holds(UpdateUsualStoreDocument, { times: 1 });
    const result = renderWrites(server);

    let tapped: Promise<boolean[]> | undefined;
    act(() => {
      tapped = Promise.all([
        result.current.writes.setPinned(banksville, true),
        result.current.writes.setPinned(banksville, false),
      ]);
    });
    await server.receives(UpdateUsualStoreDocument);
    await act(async () => undefined);

    expect(sent(server, UpdateUsualStoreDocument)).toEqual([
      { homeId: 'home-1', target: { storeId: 's1' }, isPinned: true },
    ]);

    await server.release(UpdateUsualStoreDocument);
    expect(await settledInAct(() => tapped)).toEqual([true, true]);

    expect(sent(server, UpdateUsualStoreDocument)).toEqual([
      { homeId: 'home-1', target: { storeId: 's1' }, isPinned: true },
      { homeId: 'home-1', target: { storeId: 's1' }, isPinned: false },
    ]);
    expect(rowFor(result, 'store:s1')).toMatchObject({ isPinned: false });
  });

  it('asks again what the list could save once a write is applied, not while it is queued', async () => {
    const server = pinsAnswering(() => [
      { ...BANKSVILLE, isPinned: true },
    ]).answers(ListSavingsDocument, {
      shoppingListStoreSavings: { candidates: [] },
    });
    const { result } = renderHookOnDevice(
      () => ({
        writes: useUsualStoreWrites('home-1'),
        savings: useListSavings('list-1'),
      }),
      {
        seed: [
          anAccount({ id: 'user-1', pricesOn: true }),
          aHome({ id: 'home-1' }),
          aUsualStore(BANKSVILLE),
          aShoppingList({ id: 'list-1', home: { id: 'home-1', name: 'Home' } }),
        ],
        link: server.link,
      },
    );
    await server.answered(ListSavingsDocument);

    await settledInAct(() => result.current.writes.setPinned(banksville, true));
    await server.receives(ListSavingsDocument, 2);

    server.answers(UpdateUsualStoreDocument, { updateUsualStore: null });
    await settledInAct(() =>
      result.current.writes.setPinned(banksville, false),
    );
    await act(async () => undefined);

    expect(server.requestsFor(ListSavingsDocument)).toHaveLength(2);
  });

  it('adds a picked store at once, named as the device holds it, and the answer lands it', async () => {
    const aldi: UsualStoreSeed = {
      store: { id: 's3', name: 'ALDI Wilkinsburg', address: '9 Penn Ave' },
      lastUsedAt: '2026-10-29T12:00:00.000Z',
    };
    const server = new EdgeServer()
      .answers(AddUsualStoreDocument, {
        addUsualStore: {
          __typename: 'AddUsualStorePayload',
          usualStores: listed(aldi, BANKSVILLE, MARKET_DISTRICT),
        },
      })
      .holds(AddUsualStoreDocument);
    const result = renderWrites(
      server,
      household(
        aStore({ id: 's3', name: 'ALDI Wilkinsburg', address: '9 Penn Ave' }),
      ),
    );

    let saved: Promise<boolean> | undefined;
    act(() => {
      saved = result.current.writes.add({
        store: { id: 's3', name: 'ALDI Wilkinsburg' },
      });
    });

    expect(rowFor(result, 'store:s3')).toMatchObject({
      address: '9 Penn Ave',
      addedVia: 'PICKED',
    });
    await server.release(AddUsualStoreDocument);
    expect(await settledInAct(() => saved)).toBe(true);
    expect(sent(server, AddUsualStoreDocument)).toEqual([
      { homeId: 'home-1', target: { storeId: 's3' } },
    ]);
    expect(names(result)).toEqual([
      'ALDI Wilkinsburg',
      'Giant Eagle Banksville',
      'Giant Eagle Market District',
    ]);
  });

  it('adds a whole chain by its id', async () => {
    const server = new EdgeServer().answers(AddUsualStoreDocument, {
      addUsualStore: null,
    });
    const result = renderWrites(
      server,
      household(theReference({ chains: [{ id: 'chain-aldi', name: 'ALDI' }] })),
    );

    await settledInAct(() =>
      result.current.writes.add({ chain: { id: 'chain-aldi', name: 'ALDI' } }),
    );

    expect(sent(server, AddUsualStoreDocument)).toEqual([
      { homeId: 'home-1', target: { chainId: 'chain-aldi' } },
    ]);
    expect(rowFor(result, 'chain:chain-aldi')).toMatchObject({
      addedVia: 'PICKED',
    });
  });

  it('puts a store back when its removal is refused', async () => {
    const server = new EdgeServer().answers(RemoveUsualStoreDocument, {
      removeUsualStore: {
        __typename: 'ForbiddenError',
        code: 'FORBIDDEN',
        message: 'Not a member of this home',
      },
    });
    const result = renderWrites(server);

    const saved = await settledInAct(() =>
      result.current.writes.remove(marketDistrict),
    );

    expect(saved).toBe(false);
    expect(names(result)).toEqual([
      'Giant Eagle Banksville',
      'Giant Eagle Market District',
    ]);
    expect(alertService.alert).toHaveBeenCalled();
  });

  it('says why a 21st store is refused, and unpins it again', async () => {
    const server = new EdgeServer().answers(UpdateUsualStoreDocument, {
      updateUsualStore: {
        __typename: 'ValidationError',
        code: 'VALIDATION_FAILED',
        message: 'Value is out of the permitted range',
        issues: [{ path: 'target' }],
      },
    });
    const result = renderWrites(server);

    await settledInAct(() =>
      result.current.writes.setPinned(marketDistrict, true),
    );

    expect(alertService.alert).toHaveBeenCalledWith(
      'Too many stores',
      'You can keep up to 20 stores. Remove or unpin one, then try again.',
    );
    expect(rowFor(result, 'store:s2')).toMatchObject({ isPinned: false });
  });
});

describe("a write's answered list", () => {
  const pinBanksville = async (answer: UsualStoreSeed[]) => {
    const result = renderWrites(pinsAnswering(() => answer));
    await settledInAct(() => result.current.writes.setPinned(banksville, true));
    return result;
  };

  it("takes away the owner's rows it leaves out, as another member removed them", async () => {
    const result = await pinBanksville([{ ...BANKSVILLE, isPinned: true }]);

    expect(names(result)).toEqual(['Giant Eagle Banksville']);
  });

  it('leaves them when it is full, as it may not fit them', async () => {
    const twenty = Array.from(
      { length: 20 },
      (_, at): UsualStoreSeed => ({
        store: { id: `other-${at}`, name: `Other ${at}` },
      }),
    );

    const result = await pinBanksville(twenty);

    expect(rowFor(result, 'store:s2')).toBeDefined();
  });

  it("leaves them when it is another owner's list", async () => {
    const result = await pinBanksville([
      { store: { id: 's9', name: 'Elsewhere' }, home: 'home-2' },
    ]);

    expect(names(result)).toEqual([
      'Giant Eagle Banksville',
      'Giant Eagle Market District',
    ]);
  });
});
