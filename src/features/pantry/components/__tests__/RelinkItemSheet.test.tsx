import React, { useState } from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { displayNames } from '#/test-utils/builders/itemNames';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { Text } from '#components/atoms/Text';
import { usePantryItem } from '#entities/pantryItem/pantryItemData';
import { RelinkItemSheet } from '#features/pantry/components/RelinkItemSheet';
import { ChangePantryItemItemDocument } from '#features/pantry/hooks/mutations/useMovePantryItem.generated';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { translateIn } from '#i18n';
import { ItemSuggestionsDocument } from '#features/catalog/hooks/useItemAutocomplete.generated';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { useStore } from '#store';

const t = translateIn('pantry');

/** Bananas, matched to the baby food they are not. */
const STACK = { id: 'stack-1', itemId: 'baby-food', itemName: 'Bananas' };

const BABY_FOOD = {
  id: 'baby-food',
  name: 'Banana baby food',
  displayNames: displayNames({ es: 'Papilla de plátano' }),
  imageUrl: null,
  category: null,
};
const PRODUCE = {
  id: 'produce-bananas',
  name: 'Bananas',
  displayNames: displayNames({ es: 'Plátanos' }),
  imageUrl: null,
  category: null,
};

const onConflictRefresh = jest.fn();

/** The entry's name, and its "Not this item?" sheet, open until it dismisses itself. */
function Relink() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <Text testID="entry-name">{usePantryItem(STACK.id)?.name}</Text>
      <RelinkItemSheet
        visible={open}
        onDismiss={() => setOpen(false)}
        stack={STACK}
        onConflictRefresh={onConflictRefresh}
      />
    </>
  );
}

/** Opens the sheet on the held stack, the catalog answering `suggestions`. */
async function openSheet(
  server = new EdgeServer(),
  suggestions = [BABY_FOOD, PRODUCE],
  entryName = STACK.itemName,
) {
  server.answers(ItemSuggestionsDocument, { itemSuggestions: suggestions });
  renderOnDevice(<Relink />, {
    screens: { PantryItemDetail: standIn },
    seed: [
      aPantry({
        id: 'p1',
        items: [
          aPantryItem({
            id: STACK.id,
            item: { id: BABY_FOOD.id },
            name: entryName,
            catalogName: BABY_FOOD.name,
          }),
        ],
      }),
    ],
    link: server.link,
  });
  // The opening search is debounced: it is sent after the render.
  await server.requested(ItemSuggestionsDocument);
  await server.answered(ItemSuggestionsDocument);
  return server;
}

const pickProduce = () =>
  fireEvent.press(
    screen.getByLabelText(t('relinkItem.moveTo', { name: 'Bananas' })),
  );

/** Picks the produce, and waits for the server's answer to the move. */
async function moveToProduce(server: EdgeServer) {
  pickProduce();
  await server.answered(ChangePantryItemItemDocument);
}

const sheet = () => screen.queryByTestId(pantryTestIDs.relinkSheet);

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({ isOnline: true, apiReachable: null });
});

describe('RelinkItemSheet', () => {
  it("opens searching the entry's own name, offering every match but the item it is", async () => {
    const server = await openSheet();

    expect(server.requestsFor(ItemSuggestionsDocument)).toEqual([
      { input: { query: 'Bananas', first: 10 } },
    ]);
    expect(
      screen.queryByTestId(pantryTestIDs.relinkCandidate('baby-food')),
    ).toBeNull();
    expect(
      screen.getByTestId(pantryTestIDs.relinkCandidate('produce-bananas')),
    ).toBeTruthy();
  });

  it('says when nothing but the item it is matches', async () => {
    await openSheet(new EdgeServer(), [BABY_FOOD]);

    expect(
      screen.getByText(t('empty.noResultsFor', { query: 'Bananas' })),
    ).toBeTruthy();
  });

  it('says a wider search needs a connection when nothing held matches offline', () => {
    useStore.setState({ isOnline: false, apiReachable: null });
    const server = new EdgeServer();
    renderOnDevice(<Relink />, { link: server.link });

    expect(
      screen.getByText(t('empty.noHeldMatchFor', { query: 'Bananas' })),
    ).toBeTruthy();
    expect(server.received).toEqual([]);
  });

  it.each([
    {
      wasReceiptCorrectionRecorded: false,
      said: () => t('relinkItem.moved', { name: 'Bananas' }),
    },
    {
      // The household's next receipts will read the lines as the produce.
      wasReceiptCorrectionRecorded: true,
      said: () => t('relinkItem.movedLearned', { name: 'Bananas' }),
    },
  ])(
    'moves the entry to the picked item, closes and says so (receipts learn it: $wasReceiptCorrectionRecorded)',
    async ({ wasReceiptCorrectionRecorded, said }) => {
      const server = await openSheet(
        new EdgeServer().answers(ChangePantryItemItemDocument, {
          changePantryItemItem: {
            __typename: 'ChangePantryItemItemPayload',
            wasReceiptCorrectionRecorded: wasReceiptCorrectionRecorded,
          },
        }),
      );

      await moveToProduce(server);

      expect(server.requestsFor(ChangePantryItemItemDocument)).toEqual([
        {
          input: {
            id: 'stack-1',
            itemId: 'produce-bananas',
            version: 1,
          },
        },
      ]);
      expect(sheet()).toBeNull();
      expect(toastService.success).toHaveBeenCalledWith(said());
    },
  );

  it.each([
    { entryName: 'Banana baby food', moved: 'Bananas' },
    { entryName: 'Papilla de plátano', moved: 'Plátanos' },
    { entryName: 'Sam’s snack', moved: 'Sam’s snack' },
  ])(
    'shows an entry named $entryName as $moved while the move is sent',
    async ({ entryName, moved }) => {
      const server = await openSheet(new EdgeServer(), undefined, entryName);

      pickProduce();
      await server.receives(ChangePantryItemItemDocument);

      expect(screen.getByTestId('entry-name')).toHaveTextContent(moved);
    },
  );

  it('explains a refused move and opens the stack already there', async () => {
    const server = await openSheet(
      new EdgeServer().answers(ChangePantryItemItemDocument, {
        changePantryItemItem: {
          __typename: 'DuplicatePantryItemError',
          existingPantryItemIds: ['stack-9'],
        },
      }),
    );

    await moveToProduce(server);

    expect(sheet()).toBeNull();
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    const [title, body, buttons] =
      jest.mocked(alertService.alert).mock.lastCall ?? [];
    expect([title, body]).toEqual([
      t('duplicateItem.title'),
      t('relinkItem.duplicateBody', { name: 'Bananas' }),
    ]);
    act(() => {
      buttons
        ?.find(({ text }) => text === t('relinkItem.openExisting'))
        ?.onPress?.();
    });
    expect(
      screen.getByText(standInText('PantryItemDetail', { itemId: 'stack-9' })),
    ).toBeVisible();
  });

  it('stays open on any other refusal, and says the move failed', async () => {
    const server = await openSheet(
      new EdgeServer().answers(ChangePantryItemItemDocument, {
        changePantryItemItem: {
          __typename: 'ForbiddenError',
          code: 'FORBIDDEN',
          message: 'raw server words',
        },
      }),
    );

    await moveToProduce(server);

    expect(sheet()).toBeTruthy();
    expect(alertService.alert).toHaveBeenCalledWith(
      t('relinkItem.failedTitle'),
      expect.any(String),
    );
    expect(toastService.success).not.toHaveBeenCalled();
  });

  it('stays open when the stack changed since it was read, offering to read it again', async () => {
    const server = await openSheet(
      new EdgeServer().answers(ChangePantryItemItemDocument, {
        changePantryItemItem: {
          __typename: 'ConflictError',
          code: 'VERSION_CONFLICT',
          message: 'raw server words',
        },
      }),
    );

    await moveToProduce(server);

    expect(sheet()).toBeTruthy();
    const buttons = jest.mocked(alertService.alert).mock.lastCall?.[2];
    buttons?.find(({ text }) => text === t('labels.refresh'))?.onPress?.();
    expect(onConflictRefresh).toHaveBeenCalledTimes(1);
  });
});
