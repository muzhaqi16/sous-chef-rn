import { act } from '@testing-library/react-native';
import type { DocumentNode } from 'graphql';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { toastService } from '#services/toastService';
import { isRecord } from '#utils/isRecord';
import {
  AddBrandToListDocument,
  CreateBrandListDocument,
  DeleteBrandListDocument,
  RemoveBrandFromListDocument,
  UpdateBrandListDocument,
} from '../useBrandLists.generated';
import { useBrandLists } from '../useBrandLists';

/** The id the device minted for its first `document`, as the server received it. */
function sentId(server: EdgeServer, document: DocumentNode): string {
  const [first] = server.requestsFor(document);
  const input = first?.input;
  if (!isRecord(input) || typeof input.id !== 'string') {
    throw new Error('The device sent no id');
  }
  return input.id;
}

/** The hook over the account's two lists; the server answers as `server` does. */
function renderLists(server = new EdgeServer()) {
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
  expect(rendered.result.current.lists).toHaveLength(2);
  return rendered;
}

const listOf = (lists: ReturnType<typeof useBrandLists>['lists'], id: string) =>
  lists.find(list => list.id === id);

beforeEach(() => {
  jest.spyOn(toastService, 'error').mockImplementation();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('useBrandLists', () => {
  it('reads the user’s own lists, each with its brands and notes', async () => {
    const { result } = renderLists();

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
      .answersFrom(CreateBrandListDocument, ({ input }) => ({
        createBrandList: {
          __typename: 'CreateBrandListPayload',
          brandList: {
            id: input.id,
            name: 'Snacks',
            isEnabled: true,
            version: 1,
          },
        },
      }))
      .holds(CreateBrandListDocument);
    const { result } = renderLists(server);

    let made: Promise<string | null> | undefined;
    act(() => {
      made = result.current.createList('Snacks');
    });

    await server.receives(CreateBrandListDocument);
    const minted = sentId(server, CreateBrandListDocument);
    expect(listOf(result.current.lists, minted)).toEqual({
      id: minted,
      name: 'Snacks',
      isEnabled: true,
      brands: [],
    });
    expect(server.requestsFor(CreateBrandListDocument)).toEqual([
      { input: { id: minted, name: 'Snacks', isEnabled: true } },
    ]);
    await server.release(CreateBrandListDocument);
    await act(async () => {
      await expect(made).resolves.toBe(minted);
    });
  });

  it('takes a refused list back out', async () => {
    const server = new EdgeServer().answers(CreateBrandListDocument, {
      createBrandList: {
        __typename: 'NotFoundError',
        code: 'NOT_FOUND',
        message: 'No such list',
      },
    });
    const { result } = renderLists(server);

    let made: string | null = 'unset';
    made = await act(() => result.current.createList('Snacks'));

    expect(made).toBeNull();
    expect(
      listOf(result.current.lists, sentId(server, CreateBrandListDocument)),
    ).toBeUndefined();
    expect(result.current.lists).toHaveLength(2);
  });

  // `sync/versioned-overwrites`: the queue moves a later waiting switch on to
  // the version an earlier one lands at, so offline toggles replay in order.
  it('switches a list at the version the device holds', async () => {
    const server = new EdgeServer().answers(UpdateBrandListDocument, {
      updateBrandList: null,
    });
    const { result } = renderLists(server);

    await act(() => result.current.setEnabled('list-avoid', true));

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
    const { result } = renderLists(
      new EdgeServer().answers(UpdateBrandListDocument, {
        updateBrandList: {
          __typename: 'NotFoundError',
          code: 'NOT_FOUND',
          message: 'No such list',
        },
      }),
    );

    await act(() => result.current.setEnabled('list-boycott', false));
    expect(listOf(result.current.lists, 'list-boycott')?.isEnabled).toBe(true);
  });

  it('adds a brand at once under a minted entry id, and only once', async () => {
    const server = new EdgeServer().answers(AddBrandToListDocument, {
      addBrandToList: null,
    });
    const { result } = renderLists(server);

    await act(() =>
      result.current.addBrand(
        'list-avoid',
        { id: 'brand-chips', name: 'ChipCo' },
        'too salty',
      ),
    );

    const entryId = sentId(server, AddBrandToListDocument);
    expect(listOf(result.current.lists, 'list-avoid')?.brands).toEqual([
      {
        entryId,
        brandId: 'brand-chips',
        name: 'ChipCo',
        reason: 'too salty',
      },
    ]);
    expect(server.requestsFor(AddBrandToListDocument)).toEqual([
      {
        input: {
          id: entryId,
          brandListId: 'list-avoid',
          brandId: 'brand-chips',
          reason: 'too salty',
        },
      },
    ]);

    // A brand the list already holds sends nothing.
    await act(async () => {
      await expect(
        result.current.addBrand(
          'list-boycott',
          { id: 'brand-soda', name: 'SodaCo' },
          null,
        ),
      ).resolves.toBe(true);
    });
    expect(server.requestsFor(AddBrandToListDocument)).toHaveLength(1);
  });

  it('removes a brand at once, naming its entry', async () => {
    const server = new EdgeServer().answers(RemoveBrandFromListDocument, {
      removeBrandFromList: null,
    });
    const { result } = renderLists(server);

    await act(() => result.current.removeBrand('list-boycott', 'entry-soda'));

    expect(listOf(result.current.lists, 'list-boycott')?.brands).toEqual([]);
    expect(server.requestsFor(RemoveBrandFromListDocument)).toEqual([
      { input: { id: 'entry-soda' } },
    ]);
  });

  it('deletes a list at once, and puts a refused one back where it was', async () => {
    const { result } = renderLists(
      new EdgeServer().answers(DeleteBrandListDocument, {
        deleteBrandList: {
          __typename: 'NotFoundError',
          code: 'NOT_FOUND',
          message: 'No such list',
        },
      }),
    );

    await act(() => result.current.deleteList('list-boycott'));
    expect(result.current.lists.map(list => list.id)).toEqual([
      'list-avoid',
      'list-boycott',
    ]);
  });
});
