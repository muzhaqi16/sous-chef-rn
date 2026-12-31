import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { Text } from '#components/atoms/Text';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import { theReference } from '#/test-utils/builders/reference';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  usePantryItems,
  usePantryItemsIn,
} from '#entities/pantryItem/pantryItemData';
import { holds, saidRecorded } from '#/test-utils/stockMessages';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { UpdateSuggestionDismissalDocument } from '#operations/item/item.generated';
import { ItemSuggestionsDocument } from '#features/catalog/hooks/useItemAutocomplete.generated';
import {
  CreatePantryItemDocument,
  GetPantryItemSuggestionsDocument,
  RestockPantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { isRecord } from '#utils/isRecord';
import { AddToPantrySheet } from '../AddToPantrySheet';

const t = translateIn('pantry');

type Props = React.ComponentProps<typeof AddToPantrySheet>;
type Source =
  | 'LOW_STOCK'
  | 'EXPIRING_SOON'
  | 'RECENTLY_DELETED'
  | 'FREQUENTLY_ADDED'
  | 'POPULAR';

/** A row the pantry suggests; `pantryItemId` is the stack a row names. */
interface SuggestionRow {
  id: string;
  itemId: string;
  name: string;
  source: Source;
  category: null;
  imageUrl: null;
  defaultUnitId: string | null;
  pantryItemId: string | null;
}

interface Sections {
  lowStock?: SuggestionRow[];
  expiringSoon?: SuggestionRow[];
  recentlyDeleted?: SuggestionRow[];
  frequentlyAdded?: SuggestionRow[];
  popular?: SuggestionRow[];
}

/** A catalog item the search finds, created in `unitId` by a one-tap add. */
interface Found {
  id: string;
  name: string;
  imageUrl: null;
  brands: never[];
  defaultUnit: { id: string } | null;
}

const PANTRY_ID = 'pantry-1';
const PREFIX = pantryTestIDs.addItemSheetPrefix;

const suggestion = (
  source: Source,
  itemId: string,
  name: string,
  over: Partial<SuggestionRow> = {},
): SuggestionRow => ({
  id: `${source}-${itemId}`,
  itemId,
  name,
  source,
  category: null,
  imageUrl: null,
  defaultUnitId: null,
  pantryItemId: null,
  ...over,
});
const popular = (itemId: string, name = itemId) =>
  suggestion('POPULAR', itemId, name);

const found = (id: string, name: string, unitId: string | null): Found => ({
  id,
  name,
  imageUrl: null,
  brands: [],
  defaultUnit: unitId ? { id: unitId } : null,
});

type UnitType = 'COUNT' | 'VOLUME' | 'WEIGHT';

/** One stack of milk, counted in pieces of `unitType`. */
const milkStack = (unitType: UnitType) =>
  aPantryItem({
    id: 'pi-1',
    name: 'Milk',
    quantity: 3,
    unit: { symbol: 'piece', type: unitType },
  });
const STOCKED_ITEM = 'item-pi-1';
const STOCKED_UNIT = 'unit-piece';
const PIECE = { id: STOCKED_UNIT, symbol: 'piece', type: 'COUNT' } as const;

const ADDED = {
  createPantryItem: {
    __typename: 'CreatePantryItemPayload',
    pantryItem: { id: 'pi-new' },
  },
} as const;

/** The server: it adds each stack under the id it was sent, one piece of it. */
const adding = (itemName: string) =>
  new EdgeServer().answersFrom(CreatePantryItemDocument, ({ input }) => ({
    createPantryItem: {
      __typename: 'CreatePantryItemPayload',
      pantryItem: {
        id: isRecord(input) ? String(input.id) : '',
        itemName,
        ...holds(1, STOCKED_UNIT),
        expiresOn: null,
      },
    },
  }));

const FORBIDDEN = {
  __typename: 'ForbiddenError',
  code: 'FORBIDDEN',
  message: 'No add-items access',
} as const;

const restocked = (pantryItemId: string) =>
  ({
    restockPantryItem: {
      __typename: 'RestockPantryItemPayload',
      pantryItemUsage: { id: 'usage-1', pantryItem: { id: pantryItemId } },
    },
  } as const);

/** Whether a request names `itemId` anywhere in its variables. */
const names = (itemId: string) => (variables: unknown) =>
  JSON.stringify(variables).includes(`"${itemId}"`);

// Fresh per test: a write still on its way when a test ends calls the
// callbacks it was rendered with.
let onClose = jest.fn();
let onItemAdded = jest.fn();

interface Setup {
  props?: Partial<Props>;
  sections?: Sections;
  /** The server, with what it answers beyond suggestions and search. */
  server?: EdgeServer;
  /** The pantry's one stack of milk, in a unit of this type. */
  stocked?: UnitType;
  searchFinds?: Found[];
  signedIn?: boolean;
  /** Units the device holds, beyond those its rows name. */
  units?: readonly { id: string; type: UnitType; symbol?: string }[];
}

/** What the device holds of the stack of milk, as the pantry shows it. */
function HeldMilk() {
  const [milk] = usePantryItems(['pi-1']);
  return <Text testID="held-milk">{milk?.quantity}</Text>;
}

/** Every stack the pantry shows, with its amount. */
function HeldStacks() {
  const stacks = usePantryItemsIn(PANTRY_ID) ?? [];
  return (
    <Text testID="held-stacks">
      {stacks.map(({ name, quantity }) => `${name} ${quantity}`).join(', ')}
    </Text>
  );
}
const heldStacks = () => screen.getByTestId('held-stacks').props.children;

/** The sheet as the pantry opens it, with its suggestions in. */
async function openSheet({
  props = {},
  sections = {},
  server = new EdgeServer(),
  stocked,
  searchFinds = [],
  signedIn = false,
  units = [],
}: Setup = {}) {
  server
    .answers(GetPantryItemSuggestionsDocument, {
      pantry: {
        id: PANTRY_ID,
        suggestions: {
          lowStock: [],
          expiringSoon: [],
          recentlyDeleted: [],
          frequentlyAdded: [],
          popular: [],
          ...sections,
        },
      },
    })
    .answers(ItemSuggestionsDocument, { itemSuggestions: searchFinds });
  renderOnDevice(
    <>
      <AddToPantrySheet
        visible
        pantryId={PANTRY_ID}
        onClose={onClose}
        onItemAdded={onItemAdded}
        {...props}
      />
      <HeldMilk />
      <HeldStacks />
    </>,
    {
      seed: [
        ...(signedIn ? [anAccount()] : []),
        theReference({ units }),
        aPantry({
          id: PANTRY_ID,
          locations: [{ id: 'loc-1', name: 'Chest freezer' }],
          items: stocked ? [milkStack(stocked)] : [],
        }),
      ],
      link: server.link,
    },
  );
  // Outside `act`: the sheet asks for its suggestions a frame after it opens.
  await server.requested(GetPantryItemSuggestionsDocument);
  await server.answered(GetPantryItemSuggestionsDocument);
  return server;
}

/** A suggestion's add control, as a screen reader offers it. */
const tile = (name: string) =>
  screen.getAllByLabelText(t('labels.addNamed', { name }))[0]!;
const shown = (name: string) =>
  screen.queryAllByLabelText(t('labels.addNamed', { name })).length > 0;
/** Which of `names` the sheet shows, in the order it shows them. */
const shownInOrder = (...shownNames: string[]) => {
  const labels = new Map(
    shownNames.map(name => [t('labels.addNamed', { name }), name]),
  );
  const escaped = [...labels.keys()].map(label =>
    label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  );
  const tiles = screen
    .queryAllByLabelText(new RegExp(`^(${escaped.join('|')})$`))
    .flatMap(({ props }) => {
      const name = labels.get(String(props.accessibilityLabel));
      return name ? [name] : [];
    });
  // A tile carries its label on more than one node.
  return [...new Set(tiles)];
};

let searches = 0;

/** Types a search and lets its answer render. */
async function search(server: EdgeServer, text: string) {
  searches += 1;
  fireEvent.changeText(
    screen.getByTestId(catalogTestIDs.addItemSheetSearchInput(PREFIX)),
    text,
  );
  // Outside `act`: the debounced term sends its search once `act` lets go.
  await server.requested(ItemSuggestionsDocument, searches);
  await server.answered(ItemSuggestionsDocument, searches);
}
const result = (name: string) => screen.getByText(name);

/** Presses `label` on the alert last raised, as the person answers it. */
const answerAlert = (label: string) => {
  const [, , buttons] = jest.mocked(alertService.alert).mock.calls.at(-1) ?? [];
  const pressed = buttons?.find(button => button.text === label);
  if (!pressed) throw new Error(`no ${label} on the last alert`);
  act(() => pressed.onPress?.());
};

beforeEach(() => {
  jest.clearAllMocks();
  onClose = jest.fn();
  onItemAdded = jest.fn();
  searches = 0;
});

describe('opening', () => {
  it('lists what the pantry suggests', async () => {
    await openSheet({ sections: { popular: [popular('item-b', 'Bread')] } });

    expect(screen.getByText(t('addItemSheet.addToPantry'))).toBeTruthy();
    expect(shown('Bread')).toBe(true);
  });

  it('closes from its bar, adding nothing', async () => {
    const server = await openSheet();

    fireEvent.press(screen.getByRole('button', { name: t('labels.close') }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(server.requestsFor(CreatePantryItemDocument)).toEqual([]);
  });

  it('opens on the details form when asked to, which then closes the sheet', async () => {
    await openSheet({ props: { startStep: 'details' } });

    expect(screen.getByTestId(pantryTestIDs.addDetailsNameInput)).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: t('labels.close') }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('goes back from a changed details form to the search, once it is let go', async () => {
    const server = await openSheet();
    await search(server, 'Oat');

    fireEvent.press(
      screen.getByTestId(catalogTestIDs.addManuallyButton(PREFIX)),
    );
    const name = () => screen.getByTestId(pantryTestIDs.addDetailsNameInput);
    await userEvent.setup().type(name(), ' milk');

    fireEvent.press(screen.getByRole('button', { name: t('labels.goBack') }));
    answerAlert(t('labels.cancel'));
    expect(name()).toHaveDisplayValue('Oat milk');

    fireEvent.press(screen.getByRole('button', { name: t('labels.goBack') }));
    answerAlert(t('labels.discard'));
    expect(
      screen.getByTestId(catalogTestIDs.addItemSheetSearchInput(PREFIX)),
    ).toHaveDisplayValue('Oat');
    expect(onClose).not.toHaveBeenCalled();
    expect(server.requestsFor(CreatePantryItemDocument)).toEqual([]);
  });

  it('searches for what it was opened with', async () => {
    const server = await openSheet({
      props: { initialSearchQuery: 'Oats' },
      searchFinds: [found('item-oats', 'Oats', null)],
    });
    await server.requested(ItemSuggestionsDocument);
    await server.answered(ItemSuggestionsDocument);

    expect(result('Oats')).toBeTruthy();
  });
});

describe('a suggestion', () => {
  it('leaves the list at once and is added, saying so', async () => {
    const server = await openSheet({
      sections: { popular: [popular('item-b', 'Bread')] },
      units: [PIECE],
      server: adding('Bread'),
    });

    fireEvent.press(tile('Bread'));

    expect(shown('Bread')).toBe(false);
    await server.answered(CreatePantryItemDocument);
    expect(saidRecorded()).toEqual(['Bread: 1 piece | Added to your pantry']);
    // Bread names no unit: one package, counted as its stack counts.
    expect(server.requestsFor(CreatePantryItemDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({
          item: { id: 'item-b' },
          stockAmount: { packages: { count: 1 } },
        }),
      }),
    ]);
    expect(onItemAdded).toHaveBeenCalledTimes(1);
  });

  it('sends one add for a double tap', async () => {
    const server = await openSheet({
      sections: { popular: [popular('item-b', 'Bread')] },
      server: new EdgeServer().answers(CreatePantryItemDocument, ADDED),
    });
    const bread = tile('Bread');

    fireEvent.press(bread);
    fireEvent.press(bread);
    await server.answered(CreatePantryItemDocument);

    expect(server.requestsFor(CreatePantryItemDocument)).toHaveLength(1);
  });

  it('puts back only a refused one, at its old place, and says so', async () => {
    const server = await openSheet({
      sections: {
        popular: [popular('apples'), popular('bread'), popular('cheese')],
      },
      server: new EdgeServer().answersFrom(CreatePantryItemDocument, vars =>
        names('apples')(vars) ? { createPantryItem: FORBIDDEN } : ADDED,
      ),
    });

    fireEvent.press(tile('apples'));
    fireEvent.press(tile('bread'));
    await server.answered(CreatePantryItemDocument, 2);

    expect(shownInOrder('apples', 'bread', 'cheese')).toEqual([
      'apples',
      'cheese',
    ]);
    expect(toastService.error).toHaveBeenCalledWith(t('errors.addItemFailed'));
    expect(onItemAdded).toHaveBeenCalledTimes(1);
  });

  it('restocks a stack the pantry holds instead of adding a second', async () => {
    const server = await openSheet({
      stocked: 'COUNT',
      // A held item is suggested only as an alert, never from the catalog.
      sections: {
        lowStock: [
          suggestion('LOW_STOCK', STOCKED_ITEM, 'Milk', {
            defaultUnitId: STOCKED_UNIT,
          }),
        ],
      },
      server: new EdgeServer()
        .answers(CreatePantryItemDocument, ADDED)
        .answers(RestockPantryItemDocument, restocked('pi-1')),
    });

    fireEvent.press(tile('Milk'));
    await server.requested(RestockPantryItemDocument);
    await server.answered(RestockPantryItemDocument);

    expect(server.requestsFor(RestockPantryItemDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({ id: 'pi-1' }),
      }),
    ]);
    expect(server.requestsFor(CreatePantryItemDocument)).toEqual([]);
    expect(saidRecorded()).toEqual([
      "Milk: 4 piece | Bought 1 piece · We'll estimate its date",
    ]);
    expect(onItemAdded).toHaveBeenCalledTimes(1);
  });

  it('dismisses with its ✕', async () => {
    const server = await openSheet({
      signedIn: true,
      sections: { popular: [popular('item-b', 'Bread')] },
      server: new EdgeServer().answers(UpdateSuggestionDismissalDocument, {
        updateSuggestionDismissal: {
          __typename: 'UpdateSuggestionDismissalPayload',
          itemId: 'item-b',
          isDismissed: true,
        },
      }),
    });

    fireEvent.press(
      screen.getByLabelText(t('labels.dismissNamed', { name: 'Bread' })),
    );
    expect(shown('Bread')).toBe(false);
    await server.requested(UpdateSuggestionDismissalDocument);
    await server.answered(UpdateSuggestionDismissalDocument);

    expect(shown('Bread')).toBe(false);
  });
});

describe('a row that names its stack', () => {
  it.each([
    ['lowStock', 'LOW_STOCK'],
    ['expiringSoon', 'EXPIRING_SOON'],
  ] as const)(
    'restocks that stack by one package, even past the loaded window (%s)',
    async (section, source) => {
      const server = await openSheet({
        sections: {
          [section]: [
            suggestion(source, 'item-m', 'Milk', { pantryItemId: 'pi-held' }),
          ],
        },
        server: new EdgeServer()
          .answers(CreatePantryItemDocument, ADDED)
          .answers(RestockPantryItemDocument, restocked('pi-held')),
      });

      fireEvent.press(tile('Milk'));
      await server.requested(RestockPantryItemDocument);
      await server.answered(RestockPantryItemDocument);

      expect(server.requestsFor(RestockPantryItemDocument)).toEqual([
        expect.objectContaining({
          input: expect.objectContaining({
            id: 'pi-held',
            stockAmount: { packages: { count: 1 } },
          }),
        }),
      ]);
      expect(server.requestsFor(CreatePantryItemDocument)).toEqual([]);
    },
  );

  it('adds an Add Again row, never restocking the removed stack it names', async () => {
    const server = await openSheet({
      sections: {
        recentlyDeleted: [
          suggestion('RECENTLY_DELETED', 'item-m', 'Milk', {
            pantryItemId: 'pi-old',
          }),
        ],
      },
      server: new EdgeServer()
        .answers(CreatePantryItemDocument, ADDED)
        .answers(RestockPantryItemDocument, restocked('pi-old')),
    });

    fireEvent.press(tile('Milk'));
    await server.requested(CreatePantryItemDocument);
    await server.answered(CreatePantryItemDocument);

    expect(server.requestsFor(RestockPantryItemDocument)).toEqual([]);
  });

  describe('when the server cannot size the package', () => {
    const unsized = () =>
      new EdgeServer().answers(RestockPantryItemDocument, {
        restockPantryItem: {
          __typename: 'ValidationError',
          code: 'VALIDATION_FAILED',
          message: 'state how much one package holds',
          issues: [{ path: 'stockAmount.packages.size' }],
        },
      });
    const expiring = {
      expiringSoon: [
        suggestion('EXPIRING_SOON', 'item-m', 'Milk', {
          pantryItemId: 'pi-held',
        }),
      ],
    };

    it('asks for the amount on the restock form, with no toast', async () => {
      const onRestockNeedsAmount = jest.fn(() => true);
      const server = await openSheet({
        props: { onRestockNeedsAmount },
        sections: expiring,
        server: unsized(),
      });

      fireEvent.press(tile('Milk'));
      await server.requested(RestockPantryItemDocument);
      await server.answered(RestockPantryItemDocument);

      expect(onRestockNeedsAmount).toHaveBeenCalledWith(
        'pi-held',
        t('errors.field.stockAmountPackagesSize'),
      );
      expect(toastService.success).not.toHaveBeenCalled();
      expect(toastService.error).not.toHaveBeenCalled();
      expect(onItemAdded).not.toHaveBeenCalled();
    });

    it('says why, and puts the row back, when no form can ask', async () => {
      const server = await openSheet({
        props: { onRestockNeedsAmount: () => false },
        sections: expiring,
        server: unsized(),
      });

      fireEvent.press(tile('Milk'));
      await server.requested(RestockPantryItemDocument);
      await server.answered(RestockPantryItemDocument);

      expect(toastService.error).toHaveBeenCalledWith(
        t('errors.field.stockAmountPackagesSize'),
      );
      expect(shown('Milk')).toBe(true);
    });
  });

  it('can be tapped again once its restock is refused', async () => {
    const server = await openSheet({
      sections: {
        lowStock: [
          suggestion('LOW_STOCK', 'item-m', 'Milk', {
            pantryItemId: 'pi-held',
          }),
        ],
      },
      server: new EdgeServer().answers(RestockPantryItemDocument, {
        restockPantryItem: FORBIDDEN,
      }),
    });
    fireEvent.press(tile('Milk'));
    await server.requested(RestockPantryItemDocument);
    await server.answered(RestockPantryItemDocument);
    expect(toastService.error).toHaveBeenCalledWith(
      t('addToPantry.restockFailed'),
    );

    fireEvent.press(tile('Milk'));
    await server.requested(RestockPantryItemDocument, 2);
    await server.answered(RestockPantryItemDocument, 2);

    expect(server.requestsFor(RestockPantryItemDocument)).toHaveLength(2);
  });
});

describe('a search result', () => {
  it('is added, saying so', async () => {
    const server = await openSheet({
      units: [PIECE],
      server: adding('Eggs'),
      searchFinds: [found('item-e', 'Eggs', null)],
    });
    await search(server, 'Eg');

    fireEvent.press(result('Eggs'));

    await server.requested(CreatePantryItemDocument);
    await server.answered(CreatePantryItemDocument);
    expect(saidRecorded()).toEqual(['Eggs: 1 piece | Added to your pantry']);
    expect(onItemAdded).toHaveBeenCalledTimes(1);
  });

  it('is added once while its first add is on its way', async () => {
    const server = await openSheet({
      server: new EdgeServer()
        .answers(CreatePantryItemDocument, ADDED)
        .holds(CreatePantryItemDocument),
      searchFinds: [found('item-e', 'Eggs', null)],
    });
    await search(server, 'Eg');
    fireEvent.press(result('Eggs'));
    await server.requested(CreatePantryItemDocument);
    const added = heldStacks();

    await search(server, 'Egg');
    fireEvent.press(result('Eggs'));

    expect(server.requestsFor(CreatePantryItemDocument)).toHaveLength(1);
    // Nor joined onto the stack its first add made.
    expect(heldStacks()).toBe(added);
  });

  it('adds one of a counted item in the unit it is counted in', async () => {
    const server = await openSheet({
      server: new EdgeServer().answers(CreatePantryItemDocument, ADDED),
      searchFinds: [found('item-e', 'Eggs', 'unit-pc')],
      units: [{ id: 'unit-pc', type: 'COUNT' }],
    });
    await search(server, 'Eg');

    fireEvent.press(result('Eggs'));
    await server.requested(CreatePantryItemDocument);

    expect(server.requestsFor(CreatePantryItemDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({
          item: { id: 'item-e' },
          stockAmount: { measured: { value: 1, unit: { id: 'unit-pc' } } },
        }),
      }),
    ]);
  });

  it.each([
    ['counted by weight', 'unit-g', [{ id: 'unit-g', type: 'WEIGHT' }]],
    ['counted by volume', 'unit-ml', [{ id: 'unit-ml', type: 'VOLUME' }]],
    ['in a unit the device does not hold', 'unit-tub', []],
    ['naming no unit', null, []],
  ] as const)(
    'adds one package of an item %s',
    async (_case, unitId, units) => {
      const server = await openSheet({
        server: new EdgeServer().answers(CreatePantryItemDocument, ADDED),
        searchFinds: [found('item-f', 'Feta', unitId)],
        units,
      });
      await search(server, 'Fe');

      fireEvent.press(result('Feta'));
      await server.requested(CreatePantryItemDocument);

      expect(server.requestsFor(CreatePantryItemDocument)).toEqual([
        expect.objectContaining({
          input: expect.objectContaining({
            stockAmount: { packages: { count: 1 } },
          }),
        }),
      ]);
    },
  );

  it('restocks a stack the pantry holds in the unit it would be added in', async () => {
    const server = await openSheet({
      stocked: 'COUNT',
      server: new EdgeServer()
        .answers(CreatePantryItemDocument, ADDED)
        .answers(RestockPantryItemDocument, restocked('pi-1')),
      searchFinds: [found(STOCKED_ITEM, 'Milk', STOCKED_UNIT)],
    });
    await search(server, 'Mi');

    fireEvent.press(result('Milk'));
    await server.requested(RestockPantryItemDocument);
    await server.answered(RestockPantryItemDocument);

    expect(server.requestsFor(RestockPantryItemDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({ id: 'pi-1' }),
      }),
    ]);
    expect(server.requestsFor(CreatePantryItemDocument)).toEqual([]);
  });

  it('restocks a stack held by volume by one package, never by one litre', async () => {
    const server = await openSheet({
      stocked: 'VOLUME',
      server: new EdgeServer()
        .answers(RestockPantryItemDocument, restocked('pi-1'))
        .holds(RestockPantryItemDocument),
      searchFinds: [found(STOCKED_ITEM, 'Milk', STOCKED_UNIT)],
    });
    await search(server, 'Mi');

    fireEvent.press(result('Milk'));
    await server.requested(RestockPantryItemDocument);

    expect(server.requestsFor(RestockPantryItemDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({
          id: 'pi-1',
          stockAmount: { packages: { count: 1 } },
        }),
      }),
    ]);
    expect(screen.getByTestId('held-milk')).toHaveTextContent('3');
  });

  it.each([
    ['held in another unit', 'unit-ml'],
    ['whose unit it cannot know', null],
  ])('restocks an item %s on the stack it holds', async (_case, unitId) => {
    const server = await openSheet({
      stocked: 'COUNT',
      server: new EdgeServer()
        .answers(CreatePantryItemDocument, ADDED)
        .answers(RestockPantryItemDocument, restocked('pi-1')),
      searchFinds: [found(STOCKED_ITEM, 'Milk', unitId)],
    });
    await search(server, 'Mi');

    fireEvent.press(result('Milk'));
    await server.requested(RestockPantryItemDocument);
    await server.answered(RestockPantryItemDocument);

    expect(server.requestsFor(RestockPantryItemDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({ id: 'pi-1' }),
      }),
    ]);
    expect(server.requestsFor(CreatePantryItemDocument)).toEqual([]);
  });

  // Feta held as 1 g, added by the tub: the tub joins the weighed stack at its
  // size, never as a second stack beside it.
  it('restocks a weighed stack by one package of the unit it would be added in', async () => {
    const server = await openSheet({
      stocked: 'WEIGHT',
      server: new EdgeServer()
        .answers(CreatePantryItemDocument, ADDED)
        .answers(RestockPantryItemDocument, restocked('pi-1'))
        .holds(RestockPantryItemDocument),
      searchFinds: [found(STOCKED_ITEM, 'Milk', 'unit-tub')],
    });
    await search(server, 'Mi');

    fireEvent.press(result('Milk'));
    await server.requested(RestockPantryItemDocument);

    expect(server.requestsFor(RestockPantryItemDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({
          id: 'pi-1',
          stockAmount: { packages: { count: 1 } },
        }),
      }),
    ]);
    expect(server.requestsFor(CreatePantryItemDocument)).toEqual([]);
  });

  it('puts back the suggestion a refused add took, and says so', async () => {
    const server = await openSheet({
      sections: { popular: [popular('item-m', 'Milk')] },
      server: new EdgeServer().answers(CreatePantryItemDocument, {
        createPantryItem: FORBIDDEN,
      }),
      searchFinds: [found('item-m', 'Milk', null)],
    });
    await search(server, 'Mi');

    fireEvent.press(result('Milk'));
    await server.requested(CreatePantryItemDocument);
    await server.answered(CreatePantryItemDocument);

    expect(shown('Milk')).toBe(true);
    expect(toastService.error).toHaveBeenCalledWith(
      t('errors.addItemFailedRetry'),
    );
    expect(onItemAdded).not.toHaveBeenCalled();
  });
});

describe('adding by hand', () => {
  it('carries the search into the form, with the pantry’s locations', async () => {
    const server = await openSheet({
      stocked: 'COUNT',
      searchFinds: [found('item-om', 'Oat milk', null)],
    });
    await search(server, 'Oats');

    fireEvent.press(
      screen.getByTestId(catalogTestIDs.addManuallyButton(PREFIX)),
    );

    expect(
      screen.getByTestId(pantryTestIDs.addDetailsNameInput),
    ).toHaveDisplayValue('Oats');
    fireEvent.press(screen.getByRole('tab', { name: t('labels.storage') }));
    fireEvent.changeText(
      screen.getByPlaceholderText(t('addToPantry.storageLocationPlaceholder')),
      'Che',
    );
    expect(screen.getByText('Chest freezer')).toBeTruthy();
  });

  it('closes, says so and refreshes the suggestions once the form adds', async () => {
    const server = await openSheet({
      props: { startStep: 'details' },
      units: [PIECE],
      server: adding('Oats'),
    });
    const user = userEvent.setup();
    await user.type(
      screen.getByTestId(pantryTestIDs.addDetailsNameInput),
      'Oats',
    );

    await user.press(screen.getByTestId(pantryTestIDs.addDetailsSubmitButton));
    await server.requested(CreatePantryItemDocument);
    await server.answered(CreatePantryItemDocument);

    expect(saidRecorded()).toEqual(['Oats: 1 piece | Added to your pantry']);
    expect(onItemAdded).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(server.requestsFor(GetPantryItemSuggestionsDocument)).toHaveLength(
      2,
    );
  });
});
