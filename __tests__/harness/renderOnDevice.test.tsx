import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Text } from '#components/atoms/Text';
import { Pressable } from '#components/atoms/themedComponents';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { usePantryItemBatch } from '#entities/pantryItem/pantryItemData';
import { OpenPantryItemBatchDocument } from '#entities/pantryItem/pantryItemWrites.generated';
import { useOpenPantryItemBatch } from '#entities/pantryItem/pantryItemData';
import { useUnitAutocomplete } from '#features/catalog/hooks/useUnitAutocomplete';
import { SearchUnitsDocument } from '#operations/item/unit.generated';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';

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
      { input: expect.objectContaining({ id: 'b1' }) },
    ]);
  });

  it('waits outside act for a request a render sends, then in it for the answer', async () => {
    const server = new EdgeServer().answers(SearchUnitsDocument, {
      searchUnits: [{ id: 'unit-lb', name: 'pound', symbol: 'lb' }],
    });
    const { result } = renderHookOnDevice(() => useUnitAutocomplete(), {
      link: server.link,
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

describe('EdgeServer', () => {
  const pound = { id: 'unit-lb', name: 'pound', symbol: 'lb' };

  const searchUnits = (server: EdgeServer) =>
    renderHookOnDevice(() => useUnitAutocomplete(), { link: server.link })
      .result;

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
        searchUnits: [{ id: `unit-${String(query)}`, name: String(query) }],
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
      { query: 'po', limit: 10 },
    ]);
  });

  it('refuses the requests it names with GraphQL errors until it recovers', async () => {
    const server = new EdgeServer()
      .answers(SearchUnitsDocument, { searchUnits: [pound] })
      .fails(
        SearchUnitsDocument,
        { message: 'refused', extensions: { code: 'RATE_LIMITED' } },
        { when: ({ query }) => query !== 'pound' },
      );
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
      { query: 'po', limit: 10 },
    ]);
  });
});
