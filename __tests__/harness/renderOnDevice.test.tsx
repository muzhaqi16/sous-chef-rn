import React, { useLayoutEffect, useRef, useState } from 'react';
import type { ViewInstance } from 'react-native';
import { View } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from '#components/atoms/Text';
import { Pressable } from '#components/atoms/themedComponents';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { anAccount } from '#/test-utils/builders/account';
import { deviceStore } from '#/test-utils/builders/deviceClient';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  aFeedPage,
  answerReach,
  answerScope,
  listensForPokes,
  reachChangedElsewhere,
  reachRead,
  reachReads,
  snapshotReads,
} from '#/test-utils/builders/feed';
import { aHome } from '#/test-utils/builders/home';
import { theReference } from '#/test-utils/builders/reference';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
} from '#/test-utils/builders/pantry';
import {
  apiBecameReachable,
  apiFoundDown,
  appForegrounded,
  EdgeServer,
  queueDrained,
  renderHookOnDevice,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { memoryLifecycle } from '#/test-utils/memoryPlatform';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { useHomeListings } from '#entities/home/homeData';
import { usePantryItemBatch } from '#entities/pantryItem/pantryItemData';
import { OpenPantryItemBatchDocument } from '#entities/pantryItem/pantryItemWrites.generated';
import { useOpenPantryItemBatch } from '#entities/pantryItem/pantryItemData';
import { useItemForEdit } from '#features/catalog/hooks/useItemForEdit';
import { GetItemForEditDocument } from '#features/catalog/hooks/useItemForEdit.generated';
import { useSuggestItemEdit } from '#features/catalog/hooks/useSuggestItemEdit';
import { UpdateItemDocument } from '#features/catalog/hooks/useSuggestItemEdit.generated';
import { useUnitAutocomplete } from '#features/catalog/hooks/useUnitAutocomplete';
import { HomeReplicaChangesDocument } from '#features/home/offline/homeReplica.generated';
import { useChangesNotSaved } from '#features/profile/hooks/useChangesNotSaved';
import { useRecipeMissingIngredients } from '#features/recipes/hooks/useRecipeMissingIngredients';
import { RecipeMissingIngredientsDocument } from '#features/recipes/hooks/useRecipeMissingIngredients.generated';
import { RecommendedRecipeDocument } from '#features/recipes/offline/recommendedRecipe.generated';
import { useRecommendedRecipeReading } from '#features/recipes/offline/recommendedRecipeData';
import { useShoppingListItemDetail } from '#features/shoppingList/screens/useShoppingListItemDetail';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { SearchUnitsDocument } from '#operations/item/unit.generated';
import { useAppStateLifecycle } from '#hooks/app/useAppStateLifecycle';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { useIsLiveChannelOpen } from '#hooks/subscriptions/useIsLiveChannelOpen';
import { t } from '#i18n';
import { useIsApiUnavailable, useShoppingListState } from '#store/useAppStore';
import { useStore } from '#store';
import { NetworkRequestError } from '#utils/errors/networkRequestError';

/** Stands in for a screen: what a recipe lacks, as the server matched it. */
function Missing({ recipeId }: { recipeId: string }) {
  const missing = useRecipeMissingIngredients(recipeId);
  return <Text>{missing ? [...missing].join(', ') : 'Not known'}</Text>;
}

/** Stands in for a component: a held batch, and the write that opens it. */
function OpenBatch({ id }: { id: string }) {
  const batch = usePantryItemBatch(id);
  const { openBatch } = useOpenPantryItemBatch();
  if (!batch) return null;
  return (
    <Pressable
      onPress={() => {
        void openBatch(id);
      }}
    >
      <Text>{batch.isOpened ? 'Opened' : 'Sealed'}</Text>
    </Pressable>
  );
}

const pantry = aPantry({
  id: 'p1',
  items: [
    aPantryItem({
      id: 'i1',
      name: 'Rice',
      batches: [aPantryItemBatch({ id: 'b1' })],
    }),
  ],
});

describe('renderOnDevice', () => {
  it('renders what the device holds', () => {
    renderOnDevice(<OpenBatch id="b1" />, { seed: [pantry] });

    expect(screen.getByText('Sealed')).toBeTruthy();
  });

  it('shows a write at once and sends it to the server', async () => {
    const server = new EdgeServer();
    renderOnDevice(<OpenBatch id="b1" />, {
      seed: [pantry],
      link: server.link,
    });

    fireEvent.press(screen.getByText('Sealed'));
    await server.receives(OpenPantryItemBatchDocument);

    expect(screen.getByText('Opened')).toBeTruthy();
    expect(server.requestsFor(OpenPantryItemBatchDocument)).toEqual([
      { input: expect.objectContaining({ batchId: 'b1' }) },
    ]);
  });

  it('waits outside act for a request a render sends, then in it for the answer', async () => {
    const server = new EdgeServer().answers(SearchUnitsDocument, {
      searchUnits: [{ id: 'unit-lb' }],
    });
    const { result } = renderHookOnDevice(() => useUnitAutocomplete(), {
      link: server.link,
      seed: [theReference({ units: [{ id: 'unit-lb', name: 'pound' }] })],
    });

    act(() => {
      result.current.handleSearchTermChange('po');
    });
    // The term is debounced: its update renders before the request goes.
    await server.requested(SearchUnitsDocument);
    await server.answered(SearchUnitsDocument);

    expect(result.current.displayItems.map(unit => unit.name)).toEqual([
      'pound',
    ]);
  });
});

describe('a seed', () => {
  // A line the list lacks: gone where the list is read in full, else unread.
  const useLineOfGroceries = () =>
    useShoppingListItemDetail('line-gone', 'groceries');

  it('holds a scope read in full as read', () => {
    const { result } = renderHookOnDevice(useLineOfGroceries, {
      seed: [aShoppingList({ id: 'groceries' })],
    });

    expect(result.current.notFound).toBe(true);
  });

  it('holds a scope it lands after the render as read', () => {
    const { result } = renderHookOnDevice(useLineOfGroceries);
    expect(result.current.notFound).toBe(false);

    act(() => {
      seedDevice(aShoppingList({ id: 'groceries' }));
    });

    expect(result.current.notFound).toBe(true);
  });
});

describe('a build flag', () => {
  it('reads as the test states it', () => {
    const { result } = renderHookOnDevice(
      () => useFeatureFlag('storeShelfPrices'),
      { buildFlags: { storeShelfPrices: false } },
    );

    expect(result.current).toBe(false);
  });

  it('reads as the build has it in the next test', () => {
    const { result } = renderHookOnDevice(() =>
      useFeatureFlag('storeShelfPrices'),
    );

    expect(result.current).toBe(true);
  });
});

describe('the app store', () => {
  it('keeps what a test selects for that test', () => {
    const { result } = renderHookOnDevice(useShoppingListState);

    act(() => result.current.setSelectedShoppingListId('list-1'));

    expect(result.current.selectedShoppingListId).toBe('list-1');
  });

  it('starts the next test with nothing selected', () => {
    const { result } = renderHookOnDevice(useShoppingListState);

    expect(result.current.selectedShoppingListId).toBeNull();
  });
});

describe('EdgeServer', () => {
  const pound = { id: 'unit-lb' };

  // A search answers ids; the units are the device's reference data.
  const searchUnits = (server: EdgeServer) =>
    renderHookOnDevice(() => useUnitAutocomplete(), {
      link: server.link,
      seed: [
        theReference({
          units: [
            { id: 'unit-lb', name: 'pound' },
            { id: 'unit-cup', name: 'cup' },
          ],
        }),
      ],
    }).result;

  async function type(
    result: ReturnType<typeof searchUnits>,
    server: EdgeServer,
    term: string,
    nth = 1,
  ) {
    act(() => {
      result.current.handleSearchTermChange(term);
    });
    await server.requested(SearchUnitsDocument, nth);
  }

  const names = (result: ReturnType<typeof searchUnits>) =>
    result.current.displayItems.map(unit => unit.name);

  it('answers each request from its variables', async () => {
    const server = new EdgeServer().answersFrom(
      SearchUnitsDocument,
      ({ query }) => ({
        searchUnits: [{ id: `unit-${String(query)}` }],
      }),
    );
    const result = searchUnits(server);

    await type(result, server, 'cup');
    await server.answered(SearchUnitsDocument);

    expect(names(result)).toEqual(['cup']);
  });

  it('keeps a held request in flight until it is released', async () => {
    const server = new EdgeServer()
      .answers(SearchUnitsDocument, { searchUnits: [pound] })
      .holds(SearchUnitsDocument);
    const result = searchUnits(server);

    await type(result, server, 'po');
    // Inside `act`, what the request started renders; unheld, its answer would.
    await server.receives(SearchUnitsDocument);

    expect(result.current.isLoading).toBe(true);
    expect(names(result)).not.toContain('pound');

    await server.release(SearchUnitsDocument);

    expect(result.current.isLoading).toBe(false);
    expect(names(result)).toEqual(['pound']);
  });

  it('fails a request on the transport the times it is told, then answers', async () => {
    const server = new EdgeServer()
      .answers(SearchUnitsDocument, { searchUnits: [pound] })
      .fails(SearchUnitsDocument, new Error('Network request failed'), {
        times: 1,
      });
    const result = searchUnits(server);

    await type(result, server, 'po');
    await server.answered(SearchUnitsDocument);

    expect(names(result)).not.toContain('pound');

    await type(result, server, 'pou', 2);
    await server.answered(SearchUnitsDocument, 2);

    expect(names(result)).toEqual(['pound']);
    expect(server.failed.map(request => request.variables)).toEqual([
      { query: 'po', first: 10 },
    ]);
  });

  it('refuses the requests it names with GraphQL errors until it recovers', async () => {
    const server = new EdgeServer()
      .answers(SearchUnitsDocument, { searchUnits: [pound] })
      .fails(SearchUnitsDocument, aRefusal('RATE_LIMIT_EXCEEDED'), {
        when: ({ query }) => query !== 'pound',
      });
    const result = searchUnits(server);

    await type(result, server, 'po');
    await server.answered(SearchUnitsDocument);
    expect(names(result)).not.toContain('pound');

    await type(result, server, 'pound', 2);
    await server.answered(SearchUnitsDocument, 2);
    expect(names(result)).toEqual(['pound']);

    server.recovers(SearchUnitsDocument);
    await type(result, server, 'pou', 3);
    await server.answered(SearchUnitsDocument, 3);

    expect(names(result)).toEqual(['pound']);
    expect(server.failed.map(request => request.variables)).toEqual([
      { query: 'po', first: 10 },
    ]);
  });
});

describe('an answer to another document', () => {
  it('shows what it changed of an entity a query reads, once it is answered', async () => {
    const item = {
      id: 'item-1',
      version: 1,
      name: 'Whole Milk',
      canEdit: true,
      canSuggest: false,
      displayUnit: null,
      brands: [],
    };
    const server = new EdgeServer()
      .answers(GetItemForEditDocument, { item })
      .answers(UpdateItemDocument, {
        updateItem: {
          __typename: 'UpdateItemPayload',
          item: { ...item, version: 2, name: 'Skim Milk' },
        },
      });
    const { result } = renderHookOnDevice(
      () => ({ read: useItemForEdit('item-1'), edit: useSuggestItemEdit() }),
      { link: server.link },
    );
    await server.answered(GetItemForEditDocument);
    const read = result.current.read.snapshot;
    if (!read) throw new Error('the item was not read');
    expect(read.name).toBe('Whole Milk');

    act(() => {
      void result.current.edit.submitEdit(read, {
        name: 'Skim Milk',
        type: 'FOOD',
        storageState: 'AMBIENT',
        tags: [],
        selectedImages: [],
      });
    });
    await server.answered(UpdateItemDocument);

    expect(result.current.read.snapshot?.name).toBe('Skim Milk');
  });
});

describe("on the app's links", () => {
  const missing = (id: string) => ({
    recipe: {
      id: 'r1',
      missingIngredientsConnection: { edges: [{ node: { id } }] },
    },
  });

  // No link before the transport waits on a timer, so a request the device
  // sends has reached the server once a turn of the event loop has passed.
  const sendsSettle = () =>
    act(() => new Promise<void>(resolve => setImmediate(resolve)));

  it('answers a read from what the device holds while the API is unavailable', async () => {
    const server = new EdgeServer().answers(
      RecipeMissingIngredientsDocument,
      missing('flour'),
    );
    const view = renderOnDevice(<Missing recipeId="r1" />, {
      link: server.link,
      realLinks: true,
    });
    await server.answered(RecipeMissingIngredientsDocument);

    server.answers(RecipeMissingIngredientsDocument, missing('sugar'));
    view.rerender(<Text>Away</Text>);
    useStore.setState({ isOnline: false, apiReachable: false });
    view.rerender(<Missing recipeId="r1" />);
    await sendsSettle();

    expect(screen.getByText('flour')).toBeTruthy();
    expect(server.requestsFor(RecipeMissingIngredientsDocument)).toHaveLength(
      1,
    );
  });

  /** Stands in for the app's root: the core's lifecycle, and a screen. */
  function Launched() {
    useAppStateLifecycle();
    return <Missing recipeId="r1" />;
  }

  it('shows after a relaunch what it showed before the app went to the background, with no answer', async () => {
    const server = new EdgeServer().answers(
      RecipeMissingIngredientsDocument,
      missing('flour'),
    );
    const view = renderOnDevice(<Launched />, {
      link: server.link,
      realLinks: true,
    });
    await server.answered(RecipeMissingIngredientsDocument);
    act(() => {
      memoryLifecycle().moveTo('background');
    });
    server.holds(RecipeMissingIngredientsDocument);

    await view.relaunch();

    expect(screen.getByText('flour')).toBeTruthy();
  });

  it('loses at a relaunch an answer it had not saved, as a kill in the foreground does', async () => {
    const server = new EdgeServer().answers(
      RecipeMissingIngredientsDocument,
      missing('flour'),
    );
    const view = renderOnDevice(<Launched />, {
      link: server.link,
      realLinks: true,
    });
    await server.answered(RecipeMissingIngredientsDocument);
    server.holds(RecipeMissingIngredientsDocument);

    await view.relaunch();

    expect(screen.getByText('Not known')).toBeTruthy();
  });

  it('holds its rows through a relaunch', async () => {
    const view = renderOnDevice(<OpenBatch id="b1" />, {
      seed: [pantry],
      realLinks: true,
    });

    await view.relaunch();

    expect(screen.getByText('Sealed')).toBeTruthy();
  });

  it('shows through a relaunch a write the server has not received', async () => {
    const server = new EdgeServer().fails(
      OpenPantryItemBatchDocument,
      new NetworkRequestError('Network request failed'),
    );
    const view = renderOnDevice(<OpenBatch id="b1" />, {
      seed: [anAccount({ id: 'user-1' }), pantry],
      link: server.link,
      realLinks: true,
    });
    fireEvent.press(screen.getByText('Sealed'));
    await server.receives(OpenPantryItemBatchDocument);

    await view.relaunch();

    expect(screen.getByText('Opened')).toBeTruthy();
  });

  it('keeps a write the transport lost, and sends it again once the server answers', async () => {
    const server = new EdgeServer()
      .answersFrom(OpenPantryItemBatchDocument, () => ({
        openPantryItemBatch: {
          __typename: 'OpenPantryItemBatchPayload',
          pantryItem: { id: 'i1' },
          pantry: { id: 'p1' },
        },
      }))
      .fails(
        OpenPantryItemBatchDocument,
        new NetworkRequestError('Network request failed'),
      );
    const { result } = renderHookOnDevice(
      () => ({
        batch: usePantryItemBatch('b1'),
        write: useOpenPantryItemBatch(),
      }),
      {
        seed: [
          anAccount({ id: 'user-1' }),
          aPantry({
            id: 'p1',
            items: [
              aPantryItem({
                id: 'i1',
                name: 'Rice',
                batches: [aPantryItemBatch({ id: 'b1' })],
              }),
              aPantryItem({
                id: 'i2',
                name: 'Beans',
                batches: [aPantryItemBatch({ id: 'b2' })],
              }),
            ],
          }),
        ],
        link: server.link,
        realLinks: true,
      },
    );

    await act(async () => {
      await result.current.write.openBatch('b1');
    });
    expect(result.current.batch?.isOpened).toBe(true);

    server.recovers(OpenPantryItemBatchDocument);
    await act(async () => {
      await result.current.write.openBatch('b2');
    });
    await server.receives(OpenPantryItemBatchDocument, 3);

    expect(server.requestsFor(OpenPantryItemBatchDocument)).toEqual(
      ['b1', 'b2', 'b1'].map(batchId => ({
        input: expect.objectContaining({ batchId }),
      })),
    );
    expect(server.failed).toHaveLength(1);
  });

  it('takes a replayed write the server refuses off the screen, and lists it as not saved', async () => {
    const server = new EdgeServer().fails(
      OpenPantryItemBatchDocument,
      new NetworkRequestError('Network request failed'),
      { times: 1 },
    );
    const { result } = renderHookOnDevice(
      () => ({
        batch: usePantryItemBatch('b1'),
        write: useOpenPantryItemBatch(),
        notSaved: useChangesNotSaved().changes,
      }),
      {
        seed: [anAccount({ id: 'user-1' }), pantry],
        link: server.link,
        realLinks: true,
      },
    );
    await act(async () => {
      await result.current.write.openBatch('b1');
    });
    server.fails(
      OpenPantryItemBatchDocument,
      aRefusal('FORBIDDEN', { disposition: 'FAIL' }),
    );

    expect(result.current.batch?.isOpened).toBe(true);

    await queueDrained();

    expect(result.current.batch?.isOpened).toBe(false);
    expect(result.current.notSaved).toEqual([
      expect.objectContaining({ reason: 'forbidden' }),
    ]);
  });
});

describe('a partial answer', () => {
  it('states an error beside the data, so a field it nulled reads as failed', async () => {
    const server = new EdgeServer().answers(
      RecommendedRecipeDocument,
      { recipe: null },
      { errors: [{ message: 'Internal error', path: ['recipe'] }] },
    );
    const { result } = renderHookOnDevice(
      () => useRecommendedRecipeReading('r-1'),
      { link: server.link },
    );

    await server.answered(RecommendedRecipeDocument);

    expect(result.current).toEqual({ recipe: undefined, gone: false });
  });
});

describe("the device's feed", () => {
  const signedIn = anAccount({ id: 'user-1' });
  const lakeHouse = aHome({ id: 'h1', name: 'Lake house' });
  const flat = aHome({ id: 'h2', name: 'Flat' });

  const useHomes = () =>
    useHomeListings({
      active: true,
      userId: 'user-1',
      defaultHomeId: null,
      offline: false,
    });

  const names = (result: { current: ReturnType<typeof useHomes> }) =>
    result.current.homes?.map(home => home.name).sort();

  it('reads the reach once more on a pull, keeping what the device holds', async () => {
    const server = new EdgeServer();
    const { result } = renderHookOnDevice(useHomes, {
      seed: [signedIn, lakeHouse, flat],
      link: server.link,
      feed: true,
    });
    await reachRead(server);

    await act(() => result.current.refetch());
    await reachRead(server, 2);

    expect(reachReads(server)).toHaveLength(2);
    expect(names(result)).toEqual(['Flat', 'Lake house']);
    expect(snapshotReads(server)).toEqual([]);
  });

  it('drops a held scope the stated reach leaves out, once that read is answered', async () => {
    const server = new EdgeServer();
    answerReach(server, [{ kind: SyncScopeKind.Home, id: 'h1' }]);
    const { result } = renderHookOnDevice(useHomes, {
      seed: [signedIn, lakeHouse, flat],
      link: server.link,
      feed: true,
    });

    await reachRead(server);

    expect(names(result)).toEqual(['Lake house']);
  });

  it('keeps a scope seeded after the render', async () => {
    const server = new EdgeServer();
    const { result } = renderHookOnDevice(useHomes, {
      seed: [signedIn],
      link: server.link,
      feed: true,
    });
    await reachRead(server);
    act(() => {
      seedDevice(lakeHouse);
    });

    await act(() => result.current.refetch());
    await reachRead(server, 2);

    expect(names(result)).toEqual(['Lake house']);
  });

  it('ends the wait on the reach once the pull its pass owes is answered', async () => {
    const server = new EdgeServer()
      .answers(HomeReplicaChangesDocument, {
        syncChanges: [aFeedPage('h1', { cursor: 'c2' })],
      })
      .holds(HomeReplicaChangesDocument);
    answerReach(server, [{ kind: SyncScopeKind.Home, id: 'h1', cursor: 'c2' }]);
    renderHookOnDevice(useHomes, {
      seed: [signedIn, lakeHouse],
      link: server.link,
      feed: true,
    });
    await server.receives(HomeReplicaChangesDocument);

    const reading = reachRead(server);

    await server.release(HomeReplicaChangesDocument);

    await expect(reading).resolves.toBeUndefined();
  });

  it('reads the reach again once another device changes it', async () => {
    const server = new EdgeServer();
    const { result } = renderHookOnDevice(useHomes, {
      seed: [signedIn, lakeHouse, flat],
      link: server.link,
      feed: true,
    });
    await reachRead(server);
    answerReach(server, [{ kind: SyncScopeKind.Home, id: 'h1' }]);

    await reachChangedElsewhere(server);
    await reachRead(server, 2);

    expect(names(result)).toEqual(['Lake house']);
  });

  it('reads in full a scope the server holds and the device does not', async () => {
    const server = new EdgeServer();
    answerScope(server, flat);
    const { result } = renderHookOnDevice(useHomes, {
      seed: [signedIn, lakeHouse],
      link: server.link,
      feed: true,
    });

    await reachRead(server);

    expect(names(result)).toEqual(['Flat', 'Lake house']);
    expect(snapshotReads(server)).toHaveLength(1);
  });

  it("opens its live channel over the server's socket with the session's token", async () => {
    const server = new EdgeServer();
    const { result } = renderHookOnDevice(useIsLiveChannelOpen, {
      seed: [signedIn],
      link: server.link,
      feed: true,
    });

    await listensForPokes(server);

    const { accessToken } = useStore.getState();
    expect(result.current).toBe(true);
    expect(server.sockets()).toEqual([
      {
        params: expect.objectContaining({
          authorization: `Bearer ${accessToken}`,
        }),
        token: accessToken,
        open: true,
      },
    ]);

    await server.closesSockets();

    expect(result.current).toBe(false);
    expect(server.sockets()).toEqual([
      expect.objectContaining({ open: false }),
    ]);
  });

  describe('once its test has ended', () => {
    // Its home moved, and the pull for it is never answered.
    const stuck = new EdgeServer();
    answerReach(stuck, [{ kind: SyncScopeKind.Home, id: 'h1', cursor: 'c2' }]);

    it('leaves a pull in flight', async () => {
      renderHookOnDevice(useHomes, {
        seed: [signedIn, lakeHouse],
        link: stuck.link,
        feed: true,
      });

      await stuck.receives(HomeReplicaChangesDocument);
    });

    it('runs nothing of it, and the next feed reads the reach afresh', async () => {
      const server = new EdgeServer();
      renderHookOnDevice(useHomes, {
        seed: [signedIn, lakeHouse],
        link: server.link,
        feed: true,
      });

      await reachRead(server);

      expect(reachReads(stuck)).toHaveLength(1);
    });
  });
});

describe("the device's layout", () => {
  /** Stands in for a spotlight's target: where the device laid it out. */
  function Measured() {
    const ref = useRef<ViewInstance>(null);
    const [rect, setRect] = useState('Not measured');
    useLayoutEffect(() => {
      const read = ref.current?.getBoundingClientRect();
      if (!read || read.width === 0) return;
      setRect(`${read.x},${read.y} ${read.width}x${read.height}`);
    }, []);
    return (
      <View ref={ref}>
        <Text>{rect}</Text>
      </View>
    );
  }

  /** Stands in for a view sized by its layout. */
  function Sized() {
    const [size, setSize] = useState('Not laid out');
    return (
      <View
        onLayout={({ nativeEvent: { layout } }) => {
          setSize(`${layout.width}x${layout.height}`);
        }}
      >
        <Text>{size}</Text>
      </View>
    );
  }

  it('lays a view out as it mounts, where the test states it', () => {
    renderOnDevice(<Sized />, {
      layout: { x: 0, y: 600, width: 390, height: 56 },
    });

    expect(screen.getByText('390x56')).toBeTruthy();
  });

  it('reports no layout where the test states none', () => {
    renderOnDevice(<Sized />);

    expect(screen.getByText('Not laid out')).toBeTruthy();
  });

  it("answers a view it measures with a row's rect", () => {
    renderOnDevice(<Measured />);

    expect(screen.getByText('16,120 343x44')).toBeTruthy();
  });

  it('answers it with the rect the test states', () => {
    renderOnDevice(<Measured />, {
      layout: { x: 0, y: 600, width: 390, height: 56 },
    });

    expect(screen.getByText('0,600 390x56')).toBeTruthy();
  });

  it('lays out and measures nothing once its test has ended', () => {
    render(
      <>
        <Measured />
        <Sized />
      </>,
    );

    expect(screen.getByText('Not measured')).toBeTruthy();
    expect(screen.getByText('Not laid out')).toBeTruthy();
  });
});

describe("the device's store", () => {
  const held = (
    <HeldDataGate header={{ title: 'Homes' }}>
      <Text>What the device holds</Text>
    </HeldDataGate>
  );

  it('opens once the person tries again, after it failed to open at launch', () => {
    renderOnDevice(held, { storeOpens: false });

    fireEvent.press(screen.getByText(t('labels.tryAgain')));

    expect(screen.getByText('What the device holds')).toBeTruthy();
    expect(deviceStore()).toEqual({ opens: 2, removed: 0 });
  });

  it('opens afresh once the person resets it', () => {
    renderOnDevice(held, { storeOpens: false });

    fireEvent.press(screen.getByText(t('labels.resetDeviceData')));

    expect(screen.getByText('What the device holds')).toBeTruthy();
    expect(deviceStore()).toEqual({ opens: 2, removed: 1 });
  });
});

describe('a resync', () => {
  const signedIn = anAccount({ id: 'user-1' });
  const serving = () =>
    new EdgeServer().answersFrom(
      RecipeMissingIngredientsDocument,
      ({ id }) => ({
        recipe: { id, missingIngredientsConnection: { edges: [] } },
      }),
    );
  const asked = (server: EdgeServer) =>
    server.requestsFor(RecipeMissingIngredientsDocument).map(({ id }) => id);

  /** Stands in for the app's root: the core's lifecycle, and the API's reach. */
  function Reach() {
    useAppStateLifecycle();
    return (
      <Text>{useIsApiUnavailable() ? 'API unavailable' : 'API reachable'}</Text>
    );
  }

  it('reads what is shown again once the app comes back to the foreground', async () => {
    const server = serving();
    renderOnDevice(<Missing recipeId="r1" />, {
      seed: [signedIn],
      link: server.link,
      resync: true,
    });
    await server.answered(RecipeMissingIngredientsDocument);

    await appForegrounded();
    await server.answered(RecipeMissingIngredientsDocument, 2);

    expect(asked(server)).toEqual(['r1', 'r1']);
  });

  it('reads what is shown again once the API answers again', async () => {
    const server = serving();
    renderOnDevice(<Missing recipeId="r1" />, {
      seed: [signedIn],
      link: server.link,
      resync: true,
    });
    await server.answered(RecipeMissingIngredientsDocument);

    await apiBecameReachable();
    await server.answered(RecipeMissingIngredientsDocument, 2);

    expect(asked(server)).toEqual(['r1', 'r1']);
  });

  it('finds the API down through its probe, and reads again once a foreground finds it back', async () => {
    const server = serving().health('down');
    renderOnDevice(
      <>
        <Reach />
        <Missing recipeId="r1" />
      </>,
      { seed: [signedIn], link: server.link, resync: true },
    );
    await apiFoundDown();
    expect(screen.getByText('API unavailable')).toBeTruthy();
    expect(asked(server)).toEqual([]);

    server.health('up');
    await appForegrounded();
    await server.answered(RecipeMissingIngredientsDocument);

    expect(screen.getByText('API reachable')).toBeTruthy();
    expect(asked(server)).toEqual(['r1']);
  });
});
