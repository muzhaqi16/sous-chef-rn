import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import { toastService } from '#services/toastService';
import {
  AddBrandToListDocument,
  CreateBrandListDocument,
  DeleteBrandListDocument,
  RemoveBrandFromListDocument,
  UpdateBrandListDocument,
} from '../useBrandLists.generated';
import { useBrandLists } from '../useBrandLists';

jest.mock('#utils/generateEntityId', () => ({
  generateEntityId: jest.fn(() => 'minted-1'),
}));

/** The hook over the account's two lists; the server answers as `server` does. */
async function renderLists(server = new EdgeServer()) {
  const rendered = renderHookOnDevice(() => useBrandLists(), {
    seed: [
      anAccount({
        id: 'user-1',
        brandLists: [
          {
            id: 'list-boycott',
            name: 'Boycott',
            version: 2,
            brands: [
              {
                entryId: 'entry-soda',
                brandId: 'brand-soda',
                name: 'SodaCo',
                reason: 'parent company',
              },
            ],
          },
          { id: 'list-avoid', name: 'Avoid', isEnabled: false, version: 3 },
        ],
      }),
    ],
    link: server.link,
  });
  await drainTimers();
  expect(rendered.result.current.lists).toHaveLength(2);
  return rendered;
}

const listOf = (lists: ReturnType<typeof useBrandLists>['lists'], id: string) =>
  lists.find(list => list.id === id);

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(toastService, 'error').mockImplementation();
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('useBrandLists', () => {
  it('reads the user’s own lists, each with its brands and notes', async () => {
    const { result } = await renderLists();

    // By name: neither row carries when it was made.
    expect(result.current.lists).toEqual([
      { id: 'list-avoid', name: 'Avoid', isEnabled: false, brands: [] },
      {
        id: 'list-boycott',
        name: 'Boycott',
        isEnabled: true,
        brands: [
          {
            entryId: 'entry-soda',
            brandId: 'brand-soda',
            name: 'SodaCo',
            reason: 'parent company',
          },
        ],
      },
    ]);
  });

  it('makes a list at once, switched on, under the id it sends', async () => {
    const server = new EdgeServer()
      .answers(CreateBrandListDocument, {
        createBrandList: {
          __typename: 'CreateBrandListPayload',
          brandList: {
            id: 'minted-1',
            name: 'Snacks',
            isEnabled: true,
            version: 1,
          },
        },
      })
      .holds(CreateBrandListDocument);
    const { result } = await renderLists(server);

    let made: Promise<string | null> | undefined;
    act(() => {
      made = result.current.createList('Snacks');
    });

    await drainTimers();
    expect(listOf(result.current.lists, 'minted-1')).toEqual({
      id: 'minted-1',
      name: 'Snacks',
      isEnabled: true,
      brands: [],
    });
    expect(server.requestsFor(CreateBrandListDocument)).toEqual([
      { input: { id: 'minted-1', name: 'Snacks', isEnabled: true } },
    ]);
    await server.release(CreateBrandListDocument);
    await drained(() => expect(made).resolves.toBe('minted-1'));
  });

  it('takes a refused list back out', async () => {
    const { result } = await renderLists(
      new EdgeServer().answers(CreateBrandListDocument, {
        createBrandList: {
          __typename: 'NotFoundError',
          code: 'NOT_FOUND',
          message: 'No such list',
        },
      }),
    );

    let made: string | null = 'unset';
    made = await drained(() => result.current.createList('Snacks'));

    expect(made).toBeNull();
    await drainTimers();
    expect(listOf(result.current.lists, 'minted-1')).toBeUndefined();
  });

  // `sync/versioned-overwrites`: the queue moves a later waiting switch on to
  // the version an earlier one lands at, so offline toggles replay in order.
  it('switches a list at the version the device holds', async () => {
    const server = new EdgeServer().answers(UpdateBrandListDocument, {
      updateBrandList: null,
    });
    const { result } = await renderLists(server);

    await drained(() => result.current.setEnabled('list-avoid', true));

    expect(listOf(result.current.lists, 'list-avoid')?.isEnabled).toBe(true);
    expect(server.requestsFor(UpdateBrandListDocument)).toEqual([
      {
        input: {
          id: 'list-avoid',
          isEnabled: true,
          version: 3,
        },
      },
    ]);
  });

  it('puts a refused switch back', async () => {
    const { result } = await renderLists(
      new EdgeServer().answers(UpdateBrandListDocument, {
        updateBrandList: {
          __typename: 'NotFoundError',
          code: 'NOT_FOUND',
          message: 'No such list',
        },
      }),
    );

    await drained(() => result.current.setEnabled('list-boycott', false));
    expect(listOf(result.current.lists, 'list-boycott')?.isEnabled).toBe(true);
  });

  it('adds a brand at once under a minted entry id, and only once', async () => {
    const server = new EdgeServer().answers(AddBrandToListDocument, {
      addBrandToList: null,
    });
    const { result } = await renderLists(server);

    await drained(() =>
      result.current.addBrand(
        'list-avoid',
        { id: 'brand-chips', name: 'ChipCo' },
        'too salty',
      ),
    );

    expect(listOf(result.current.lists, 'list-avoid')?.brands).toEqual([
      {
        entryId: 'minted-1',
        brandId: 'brand-chips',
        name: 'ChipCo',
        reason: 'too salty',
      },
    ]);
    expect(server.requestsFor(AddBrandToListDocument)).toEqual([
      {
        input: {
          id: 'minted-1',
          brandListId: 'list-avoid',
          brandId: 'brand-chips',
          reason: 'too salty',
        },
      },
    ]);

    // A brand the list already holds sends nothing.
    await drained(() =>
      expect(
        result.current.addBrand(
          'list-boycott',
          { id: 'brand-soda', name: 'SodaCo' },
          null,
        ),
      ).resolves.toBe(true),
    );
    expect(server.requestsFor(AddBrandToListDocument)).toHaveLength(1);
  });

  it('removes a brand at once, naming its entry', async () => {
    const server = new EdgeServer().answers(RemoveBrandFromListDocument, {
      removeBrandFromList: null,
    });
    const { result } = await renderLists(server);

    await drained(() =>
      result.current.removeBrand('list-boycott', 'entry-soda'),
    );

    expect(listOf(result.current.lists, 'list-boycott')?.brands).toEqual([]);
    expect(server.requestsFor(RemoveBrandFromListDocument)).toEqual([
      { input: { id: 'entry-soda' } },
    ]);
  });

  it('deletes a list at once, and puts a refused one back where it was', async () => {
    const { result } = await renderLists(
      new EdgeServer().answers(DeleteBrandListDocument, {
        deleteBrandList: {
          __typename: 'NotFoundError',
          code: 'NOT_FOUND',
          message: 'No such list',
        },
      }),
    );

    await drained(() => result.current.deleteList('list-boycott'));
    expect(result.current.lists.map(list => list.id)).toEqual([
      'list-avoid',
      'list-boycott',
    ]);
  });
});
