import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { Text } from '#components/atoms/Text';
import { Pressable } from '#components/atoms/themedComponents';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { usePantryItemBatch } from '#entities/pantryItem/pantryItemData';
import { OpenPantryItemBatchDocument } from '#features/pantry/graphql/pantry.generated';
import { useOpenPantryItemBatch } from '#features/pantry/hooks/mutations/useOpenPantryItemBatch';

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
});
