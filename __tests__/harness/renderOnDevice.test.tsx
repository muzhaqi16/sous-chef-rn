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
