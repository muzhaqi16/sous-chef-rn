import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aHome, type HomeSeed } from '#/test-utils/builders/home';
import {
  aPantry,
  aPantryItem,
  type PantryItemBatchSeed,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import {
  aShoppingList,
  noShoppingLists,
} from '#/test-utils/builders/shoppingList';
import { nextSaid, saidRecorded } from '#/test-utils/stockMessages';
import { inLanguage } from '#/test-utils/inLanguage';
import {
  beforeTheReference,
  theReference,
  unitIdOf,
} from '#/test-utils/builders/reference';
import { Text } from '#components/atoms/Text';
import { kitTestIDs } from '#components/testIDs';
import type { ReadingSystem } from '#domain/measure';
import type { Money } from '#domain/money';
import { catalogTestIDs } from '#features/catalog/testIDs';
import {
  AdjustPantryItemQuantityDocument,
  DeletePantryItemDocument,
  UpdatePantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import { OpenPantryItemBatchDocument } from '#entities/pantryItem/pantryItemWrites.generated';
import { RecordPantryStockCheckDocument } from '#features/pantry/hooks/useStockCheck.generated';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { AdjustmentKind, UsagePurpose } from '#graphql/generated/schemaTypes';
import { AddItemToShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { translateIn } from '#i18n';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { todayKey } from '#utils/dateUtils';
import { addDaysToKey } from '#domain/dateKey';
import {
  GetPantryItemDocument,
  type GetPantryItemQuery,
} from '#features/pantry/hooks/usePantryItemDetailData.generated';
import { FixCountSheet } from '#features/pantry/components/modals/FixCountSheet';
import { PantryItemDetail } from '../PantryItemDetail';
import { confirmAlert } from '#/test-utils/alerts';
import { clockAt } from '#/test-utils/clockAt';

const t = translateIn('pantry');
const tShoppingList = translateIn('shoppingList');

/**
 * The screens the detail opens. Its own route stands in too, so a survivor
 * that takes its place shows which stack it is.
 */
const reached = {
  PantryItemDetail: standIn,
  PantryItem: standIn,
  RecipeDetail: standIn,
};

const TODAY = todayKey();
const day = (offset: number) => addDaysToKey(TODAY, offset);
const usd = (amount: number): Money => ({ amount, currencyCode: 'USD' });

type Stack = Omit<PantryItemSeed, 'id'>;

/**
 * Two litres of good milk in the fridge, labelled as the household keeps it:
 * unpriced, its batches undated, its catalog item with no photo or facts.
 */
const MILK: Stack = {
  name: 'Milk',
  quantity: 2,
  unit: { symbol: 'L', type: 'VOLUME' },
  storageState: 'REFRIGERATED',
  condition: 'GOOD',
  brand: 'Organic Valley',
  category: 'Dairy',
  storageNotes: 'Keep cold',
  tags: ['organic', 'dairy'],
  costPerUnit: null,
  totalCost: null,
  earliestBatchExpiresOn: null,
  canSuggest: false,
  photos: [],
  nutrition: null,
};

/** What the person may do in the home: an owner may do everything. */
type Membership = Pick<HomeSeed, 'role' | 'rights'>;
const OWNER: Membership = { role: 'OWNER' };
const EDITS_NOT_REMOVES: Membership = {
  role: 'MEMBER',
  rights: { canRemoveItems: false },
};
const VIEWER: Membership = { role: 'GUEST' };

/** Stands in for the recipes that use the item, which navigation fills in. */
const RecipesSection = ({ itemName }: { itemName: string }) => (
  <Text>{`Recipes with ${itemName}`}</Text>
);

interface Open {
  /** The milk as the device holds it; not held at all when null. */
  stack?: Stack | null;
  batches?: readonly PantryItemBatchSeed[];
  itemId?: string;
  membership?: Membership;
  /** The others in the home; nobody unless said. */
  members?: HomeSeed['members'];
  readsIn?: ReadingSystem;
  server?: EdgeServer;
  stockChecks?: boolean;
  /** The pantry lands before the reference data, so its units are not held. */
  aheadOfReference?: boolean;
  /** The shopping lists the device holds; none unless said. */
  lists?: readonly Seed[];
  /** Opened from the tabs, which stand beneath it; else it is the only screen. */
  fromTabs?: boolean;
}

/**
 * A server that still holds the milk, with no usage of it recorded and no
 * flag of the person's own.
 */
const holdingIt = () =>
  new EdgeServer()
    .answers(GetPantryItemDocument, {
      pantryItem: {
        id: 'pi1',
        version: 1,
        usageRecordsConnection: { totalCount: 0, edges: [] },
      },
    })
    .answers(MyFeatureFlagsDocument, {
      me: { id: 'user-1', featureFlags: [] },
    });

/** The detail as the pantry opens it, over the home's pantry holding the milk. */
function renderDetail({
  stack = MILK,
  batches,
  itemId = 'pi1',
  membership = OWNER,
  members,
  readsIn = 'METRIC',
  server = holdingIt(),
  stockChecks = true,
  aheadOfReference = false,
  lists = [],
  fromTabs = false,
}: Open = {}) {
  const pantry = aPantry({
    id: 'p1',
    homeId: 'home-1',
    selected: true,
    items: stack ? [aPantryItem({ id: 'pi1', ...stack, batches })] : [],
  });
  renderOnDevice(
    <>
      <PantryItemDetail
        route={{ params: { itemId } }}
        RecipesSection={RecipesSection}
      />
      <FixCountSheet />
    </>,
    {
      screens: reached,
      ...(fromTabs && { from: { name: 'Home' } }),
      seed: [
        anAccount({ readsIn, pricesOn: true }),
        aHome({ id: 'home-1', pantries: ['p1'], members, ...membership }),
        aheadOfReference ? beforeTheReference(pantry) : pantry,
        ...lists,
      ],
      link: server.link,
      buildFlags: { pantryTrackingFoundation: stockChecks },
    },
  );
  return server;
}

/** The detail once its stack has been read. */
async function openDetail(options: Open = {}) {
  const server = renderDetail(options);
  await server.answered(GetPantryItemDocument);
  return server;
}

/** A header action, in the bar or in the "more" menu it overflowed into. */
const headerAction = (testID: string) => {
  const more = screen.queryByTestId(kitTestIDs.headerMoreButton);
  if (more) fireEvent.press(more);
  return screen.queryByTestId(testID);
};

/** Runs a header action, in the bar or in the "more" menu. */
const pressHeaderAction = (testID: string) => {
  const action = headerAction(testID);
  if (!action) throw new Error(`no header action ${testID}`);
  fireEvent.press(action);
};

/** The four jobs on the page, and what the sheet each opens asks for. */
const JOBS = [
  {
    job: 'Bought more',
    button: pantryTestIDs.itemBoughtMoreButton,
    asks: () => screen.getByTestId(pantryTestIDs.restockQuantity),
  },
  {
    job: 'Use',
    button: pantryTestIDs.itemUseButton,
    asks: () => screen.getByTestId(pantryTestIDs.consumeQuantity),
  },
  {
    job: 'Throw out',
    button: pantryTestIDs.itemThrowOutButton,
    asks: () => screen.getByText(t('recordWaste.wasteReason')),
  },
  {
    job: 'Fix the count',
    button: pantryTestIDs.itemCountButton,
    asks: () => screen.getByTestId(pantryTestIDs.countAmount),
  },
];

/** What each job tells a person who taps it and can't do it; null where they can. */
const whatJobsSay = () =>
  JOBS.map(({ job, button }) => {
    const tile = screen.getByTestId(button);
    if (tile.props.accessibilityState?.disabled !== true) return [job, null];
    fireEvent.press(tile);
    return [job, jest.mocked(toastService.info).mock.lastCall?.[0]];
  });

const shown = (text: string | RegExp) => screen.queryAllByText(text).length > 0;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('what the stack is', () => {
  it('names it, with its brand, category, place, notes and tags', async () => {
    await openDetail();

    expect(shown('Milk')).toBe(true);
    expect(shown('Organic Valley')).toBe(true);
    expect(shown(/Dairy/)).toBe(true);
    expect(shown(/Fridge/)).toBe(true);
    expect(shown('Keep cold')).toBe(true);
    expect(shown('organic')).toBe(true);
  });

  it('wraps a long category and place inside the page', async () => {
    await openDetail({ stack: { ...MILK, category: 'Nut & Seed Butters' } });

    expect(screen.getByText('Nut & Seed Butters in Fridge')).toHaveStyle({
      flexShrink: 1,
    });
  });

  it.each<
    [
      string,
      number,
      'LABEL' | 'LONG_LIFE_ESTIMATE' | 'PERISHABLE_ESTIMATE',
      string[],
      string[],
    ]
  >([
    [
      'marks a shelf-life guess with ≈ and a stated date with nothing',
      5,
      'PERISHABLE_ESTIMATE',
      ['≈ 5 days'],
      [],
    ],
    [
      'asks for a check on a perishable guess that has only just passed',
      -1,
      'PERISHABLE_ESTIMATE',
      [t('labels.expiryDueCheck'), '≈ 1 day ago'],
      [t('labels.expired')],
    ],
    [
      'asks for a check, never "expired", on a passed long-life estimate',
      -21,
      'LONG_LIFE_ESTIMATE',
      [t('labels.expiryDueCheck'), '≈ 21 days ago'],
      [t('labels.expired')],
    ],
    [
      'says how long ago under an Expired header',
      -3,
      'LABEL',
      [t('labels.expired'), '3 days ago'],
      [],
    ],
  ])('%s', async (_, days, expiryKind, says, never) => {
    await openDetail({ stack: { ...MILK, expiresOn: day(days), expiryKind } });

    for (const text of says) expect([text, shown(text)]).toEqual([text, true]);
    for (const text of never)
      expect([text, shown(text)]).toEqual([text, false]);
  });

  it.each([
    [90, 'LONG_LIFE_ESTIMATE', 'labels.bestQuality', '≈ 3 months', false],
    [-3, 'LABEL', 'labels.pastBest', '3 days ago', false],
    [-3, 'LABEL', 'labels.expired', '3 days ago', true],
  ] as const)(
    'dates a frozen stack %i days away, %s, under %s',
    async (days, expiryKind, header, when, expired) => {
      await openDetail({
        stack: {
          ...MILK,
          storageState: 'FROZEN',
          wasPastDateWhenFrozen: expired,
          expiresOn: day(days),
          expiryKind,
        },
      });

      expect([shown(t(header)), shown(when)]).toEqual([true, true]);
      expect(shown(t('labels.expired'))).toBe(expired);
    },
  );

  it('reads a fractional amount as a cooking fraction', async () => {
    await openDetail({
      stack: {
        ...MILK,
        quantity: 1.25,
        unit: { symbol: 'cup', type: 'VOLUME', isDisplayedAsFraction: true },
      },
    });

    // Said once on the page, beside the name.
    expect(screen.getAllByText('1 1/4 cups')).toHaveLength(1);
  });

  // A reading names its unit by id alone: a bare figure would read as a count.
  it('shows the stack before the device holds its unit, and its amount once that lands', async () => {
    await openDetail({ aheadOfReference: true });

    expect(shown('Milk')).toBe(true);
    expect(shown('2')).toBe(false);

    act(() => {
      seedDevice(
        theReference({
          units: [{ id: unitIdOf('L'), symbol: 'L', type: 'VOLUME' }],
        }),
      );
    });

    expect(shown('2 L')).toBe(true);
  });

  // A count is worked in the stack's unit, so it is asked once that lands.
  it('asks for its count once the device holds its unit', async () => {
    await openDetail({ aheadOfReference: true });
    fireEvent.press(screen.getByTestId(pantryTestIDs.itemCountButton));
    expect(screen.queryByTestId(pantryTestIDs.countAmount)).toBeNull();

    act(() => {
      seedDevice(
        theReference({
          units: [{ id: unitIdOf('L'), symbol: 'L', type: 'VOLUME' }],
        }),
      );
    });

    expect(screen.getByTestId(pantryTestIDs.countAmount)).toHaveProp(
      'value',
      '2',
    );
  });

  it('keeps decimals, to three places, for a unit that opts out of fractions', async () => {
    await openDetail({ stack: { ...MILK, quantity: 177.4412 } });

    expect(shown('177.441 L')).toBe(true);
  });
});

describe('how long it has been in the pantry', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('counts calendar days, so a stack added late yesterday is a day old', async () => {
    clockAt(new Date(2026, 2, 8, 9, 0));

    await openDetail({
      stack: { ...MILK, createdAt: new Date(2026, 2, 7, 23, 0).toISOString() },
    });

    expect(shown(t('labels.durationDays', { count: 1 }))).toBe(true);
  });

  it('reads a stack added ahead of the device clock as added today', async () => {
    const now = new Date(2026, 2, 8, 23, 59, 45);
    clockAt(now);

    await openDetail({
      stack: {
        ...MILK,
        createdAt: new Date(now.getTime() + 30_000).toISOString(),
      },
    });

    expect(shown(t('labels.today'))).toBe(true);
    expect(shown(t('labels.durationDays', { count: -1 }))).toBe(false);
  });

  it('starts again on the day it is bought after it had run out', async () => {
    const at = (month: number, date: number) =>
      new Date(2026, month - 1, date, 12, 0).toISOString();
    clockAt(new Date(2026, 9, 8, 18, 0));

    await openDetail({
      stack: { ...MILK, createdAt: at(1, 5) },
      batches: [
        {
          id: 'january',
          quantity: 0,
          status: 'DEPLETED',
          createdAt: at(1, 5),
          depletedAt: at(10, 1),
        },
        { id: 'october', quantity: 2, createdAt: at(10, 8) },
      ],
    });

    expect(shown(t('labels.today'))).toBe(true);
    expect(shown('Oct 8, 2026')).toBe(true);
    expect(shown('Jan 5, 2026')).toBe(false);
  });
});

describe('the states it can be in', () => {
  it('shows the screen, not the stack, while it is read', async () => {
    const server = renderDetail({
      stack: null,
      server: holdingIt().holds(GetPantryItemDocument),
    });
    await server.receives(GetPantryItemDocument);

    expect(screen.getByTestId(pantryTestIDs.itemDetail)).toBeVisible();
    expect(shown('Milk')).toBe(false);
  });

  it('says a stack the server holds nothing for is gone, not that it failed', async () => {
    await openDetail({
      stack: null,
      server: new EdgeServer().answers(GetPantryItemDocument, {
        pantryItem: null,
      }),
    });

    expect(screen.getByTestId(pantryTestIDs.itemRemoved)).toBeVisible();
    expect(screen.queryByTestId(kitTestIDs.stateError)).toBeNull();
  });

  // A refusal, not a failed load: retrying cannot show it.
  it('says a stack the viewer may no longer see is hidden, with no retry', async () => {
    await openDetail({
      stack: null,
      server: new EdgeServer().fails(
        GetPantryItemDocument,
        aRefusal('FORBIDDEN'),
      ),
    });

    expect(screen.getByTestId(pantryTestIDs.itemHidden)).toBeVisible();
    expect(screen.queryByTestId(kitTestIDs.stateError)).toBeNull();
  });

  // Spec app/state-views, "A detail screen whose read fails".
  it('shows the shared failure view, with a retry, when its read fails', async () => {
    await openDetail({
      stack: null,
      server: new EdgeServer().fails(
        GetPantryItemDocument,
        aRefusal('INTERNAL_SERVER_ERROR'),
      ),
    });

    expect(screen.getByTestId(kitTestIDs.stateError)).toBeVisible();
    expect(shown(t('labels.tryAgain'))).toBe(true);
  });

  it('shows the survivor in place of a stack merged into it', async () => {
    await openDetail({ itemId: 'pi-merged' });

    expect(
      screen.getByText(standInText('PantryItemDetail', { itemId: 'pi1' })),
    ).toBeVisible();
  });

  it('stays put when the answer is the stack it asked for', async () => {
    await openDetail();

    expect(
      screen.queryByText(standInText('PantryItemDetail', { itemId: 'pi1' })),
    ).toBeNull();
  });

  describe('offline', () => {
    const noServer = () =>
      new EdgeServer().fails(GetPantryItemDocument, new Error('offline'));

    beforeEach(() => useStore.setState({ apiReachable: false }));
    afterEach(() => useStore.setState({ apiReachable: true }));

    it('says a stack the device does not hold needs a connection, never spinning', async () => {
      await openDetail({ stack: null, server: noServer() });

      expect(screen.getByTestId(kitTestIDs.stateOffline)).toBeVisible();
    });

    it('shows a stack the device holds whole', async () => {
      await openDetail({ server: noServer() });

      expect(shown('Milk')).toBe(true);
    });

    it.each([
      { who: 'someone who may edit', membership: OWNER, offered: true },
      { who: 'a viewer', membership: VIEWER, offered: false },
    ])(
      'offers Edit on a held stack to $who: $offered',
      async ({ membership, offered }) => {
        await openDetail({ membership, server: noServer() });

        expect(headerAction(pantryTestIDs.itemEditButton) !== null).toBe(
          offered,
        );
      },
    );
  });
});

describe('what a member may do', () => {
  it('offers an owner every action', async () => {
    await openDetail();

    for (const action of [
      pantryTestIDs.itemAddToListButton,
      pantryTestIDs.itemEditButton,
      catalogTestIDs.entryPhotoChangeButton,
      pantryTestIDs.itemRelinkButton,
      pantryTestIDs.itemDeleteButton,
    ]) {
      expect([action, headerAction(action) !== null]).toEqual([action, true]);
    }
  });

  // The API gates delete alone on `canRemoveItems`.
  it('offers edit and discard, but no delete, to a member who may not remove', async () => {
    await openDetail({
      membership: EDITS_NOT_REMOVES,
      stack: { ...MILK, expiresOn: day(-1), earliestBatchExpiresOn: day(-1) },
    });

    expect(headerAction(pantryTestIDs.itemEditButton)).not.toBeNull();
    expect(headerAction(pantryTestIDs.itemDiscardButton)).not.toBeNull();
    expect(headerAction(pantryTestIDs.itemDeleteButton)).toBeNull();
  });

  it('offers a viewer no change to the stack', async () => {
    await openDetail({ membership: VIEWER });

    for (const action of [
      pantryTestIDs.itemAddToListButton,
      pantryTestIDs.itemEditButton,
      catalogTestIDs.entryPhotoChangeButton,
      pantryTestIDs.itemRelinkButton,
      pantryTestIDs.itemDeleteButton,
    ]) {
      expect([action, headerAction(action)]).toEqual([action, null]);
    }
  });

  it('tells a viewer who taps a job that they may only look', async () => {
    await openDetail({ membership: VIEWER });

    expect(whatJobsSay()).toEqual(
      JOBS.map(({ job }) => [job, t('pantrySettings.readOnlyNote')]),
    );
  });

  it('offers no catalog match to correct, and no recipes to try, without an account', async () => {
    await openDetail();
    act(() => seedDevice(aDeviceProfile({ id: 'user-1' })));

    expect(headerAction(pantryTestIDs.itemEditButton)).not.toBeNull();
    expect(headerAction(pantryTestIDs.itemRelinkButton)).toBeNull();
    expect(shown('Recipes with Milk')).toBe(false);
  });

  it('opens the edit form from Edit', async () => {
    await openDetail();

    pressHeaderAction(pantryTestIDs.itemEditButton);
    await act(() => Promise.resolve());

    expect(
      screen.getByText(standInText('PantryItem', { itemId: 'pi1' })),
    ).toBeVisible();
  });
});

describe('adding it to the shopping list', () => {
  const low: Stack = {
    ...MILK,
    unit: { symbol: 'pc', type: 'COUNT' },
    minQuantity: 2,
    restockQuantity: 5,
  };
  const groceries = aShoppingList({
    id: 'list-1',
    name: 'Groceries',
    home: { id: 'home-1', name: 'Home' },
  });
  const add = () => pressHeaderAction(pantryTestIDs.itemAddToListButton);

  it('adds what it is short of to the list worked in, once while adding, and names the list', async () => {
    const server = await openDetail({
      stack: low,
      lists: [groceries],
      server: holdingIt()
        .answers(AddItemToShoppingListDocument, {
          addItemsToShoppingList: {
            __typename: 'AddItemsToShoppingListPayload',
            results: [{ index: 0, didSucceed: true, failure: null }],
          },
        })
        .holds(AddItemToShoppingListDocument),
    });

    add();
    await server.receives(AddItemToShoppingListDocument);
    add();
    const said = nextSaid();
    await server.release(AddItemToShoppingListDocument);
    await act(() => said);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([
      {
        input: {
          shoppingListId: 'list-1',
          items: [
            expect.objectContaining({
              quantity: { value: 3, unit: { id: unitIdOf('pc') } },
            }),
          ],
        },
      },
    ]);
    expect(saidRecorded()).toEqual([
      t('toasts.addedItemsToList', { count: 1, listName: 'Groceries' }),
    ]);
  });

  it('says why when the list refuses it', async () => {
    const server = await openDetail({
      lists: [groceries],
      server: holdingIt().answers(AddItemToShoppingListDocument, {
        addItemsToShoppingList: {
          __typename: 'ForbiddenError',
          code: 'FORBIDDEN',
          message: 'Not yours',
        },
      }),
    });

    add();
    await server.answered(AddItemToShoppingListDocument);

    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      t('errors.codes.forbidden'),
    );
    expect(saidRecorded()).toEqual([]);
  });

  it('says why when the list worked in takes nothing from the person', async () => {
    const shared = aShoppingList({
      id: 'list-1',
      name: 'Groceries',
      owner: { id: 'user-2', name: 'Ana' },
      collaborators: [{ personId: 'user-1' }],
    });
    const server = await openDetail({ lists: [shared] });

    add();

    expect(toastService.info).toHaveBeenCalledWith(
      tShoppingList('shoppingListPicker.noAddPermission', {
        listName: 'Groceries',
      }),
    );
    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);
  });

  it('asks for a list to add to when there is none', async () => {
    const server = await openDetail({ lists: [noShoppingLists] });

    add();

    expect(
      screen.getByText(tShoppingList('shoppingListPicker.newList')),
    ).toBeVisible();
    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);
  });
});

describe('deleting the stack', () => {
  it('goes back to where it was opened once confirmed, before the server answers', async () => {
    const server = await openDetail({ fromTabs: true });

    pressHeaderAction(pantryTestIDs.itemDeleteButton);
    confirmAlert();
    await server.receives(DeletePantryItemDocument);

    expect(screen.getByText(standInText('Home'))).toBeVisible();
  });
});

// The server refuses it where no batch it holds is past its date.
describe('discarding what has expired', () => {
  it.each<{
    why: string;
    stack: Stack;
    batches?: Open['batches'];
    offered: boolean;
  }>([
    {
      why: 'its date has passed',
      stack: { ...MILK, expiresOn: day(-1), earliestBatchExpiresOn: day(-1) },
      offered: true,
    },
    {
      why: 'it is marked expired, and held in no batch',
      stack: { ...MILK, condition: 'EXPIRED' },
      offered: true,
    },
    {
      why: 'it is marked expired, and its batch is in date',
      stack: { ...MILK, condition: 'EXPIRED' },
      batches: [{ id: 'b1', expiresOn: day(5) }],
      offered: false,
    },
    {
      // The server takes a guess on its day of grace, before it marks it.
      why: 'a guessed date passed only yesterday',
      stack: {
        ...MILK,
        expiryKind: 'PERISHABLE_ESTIMATE',
        expiresOn: day(-1),
        earliestBatchExpiresOn: day(-1),
      },
      offered: true,
    },
    {
      why: 'it expires today',
      stack: { ...MILK, expiresOn: TODAY, earliestBatchExpiresOn: TODAY },
      offered: false,
    },
    {
      // An edit moves only the item's date; the server finds no expired batch.
      why: 'only the item date, not its batches, has passed',
      stack: { ...MILK, expiresOn: day(-1), earliestBatchExpiresOn: null },
      batches: [{ id: 'b1', expiresOn: null }],
      offered: false,
    },
    {
      why: 'nothing is left of it',
      stack: { ...MILK, quantity: 0, condition: 'EXPIRED' },
      offered: false,
    },
  ])('is offered when $why: $offered', async ({ stack, batches, offered }) => {
    await openDetail({ stack, batches });

    expect(headerAction(pantryTestIDs.itemDiscardButton) !== null).toBe(
      offered,
    );
  });

  it.each<{
    when: string;
    expiresOn: string;
    expiryKind?: 'PERISHABLE_ESTIMATE';
    offered: boolean;
  }>([
    { when: 'is past its date', expiresOn: day(-2), offered: true },
    { when: 'expires today', expiresOn: TODAY, offered: false },
    {
      when: 'is a guess a day past',
      expiresOn: day(-1),
      expiryKind: 'PERISHABLE_ESTIMATE',
      offered: true,
    },
  ])(
    'is offered when an active batch $when: $offered',
    async ({ expiresOn, expiryKind, offered }) => {
      await openDetail({
        batches: [{ id: 'b1', status: 'ACTIVE', expiresOn, expiryKind }],
      });

      expect(headerAction(pantryTestIDs.itemDiscardButton) !== null).toBe(
        offered,
      );
    },
  );
});

// A stack's date can be let go of: no reminder, count or list includes it.
describe('stopping tracking the date', () => {
  it.each<{
    why: string;
    stack: Stack;
    membership: Membership;
    offered: boolean;
  }>([
    {
      why: 'it has a date',
      stack: { ...MILK, expiresOn: day(3) },
      membership: OWNER,
      offered: true,
    },
    { why: 'it has no date', stack: MILK, membership: OWNER, offered: false },
    {
      why: 'the member may only view',
      stack: { ...MILK, expiresOn: day(3) },
      membership: VIEWER,
      offered: false,
    },
  ])(
    'is offered when $why: $offered',
    async ({ stack, membership, offered }) => {
      await openDetail({ stack, membership });

      expect(
        headerAction(pantryTestIDs.itemStopTrackingDateButton) !== null,
      ).toBe(offered);
    },
  );

  it('asks first, as no date comes back, and clears it only once confirmed', async () => {
    const alert = jest.spyOn(alertService, 'alert');
    const asked = new Promise<Parameters<typeof alertService.alert>[2]>(
      resolve => {
        alert.mockImplementation((_title, _body, buttons) => resolve(buttons));
      },
    );
    const server = await openDetail({
      stack: { ...MILK, expiresOn: day(3) },
      server: holdingIt().answers(UpdatePantryItemDocument, {
        updatePantryItem: null,
      }),
    });

    pressHeaderAction(pantryTestIDs.itemStopTrackingDateButton);
    const buttons = await act(() => asked);
    expect(server.requestsFor(UpdatePantryItemDocument)).toEqual([]);

    const confirm = buttons?.find(button => button.style === 'destructive');
    if (!confirm?.onPress) throw new Error('no confirm button');
    act(() => confirm.onPress?.());
    await server.answered(UpdatePantryItemDocument);

    expect(server.requestsFor(UpdatePantryItemDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({ id: 'pi1', expiresOn: null }),
      }),
    ]);
    alert.mockRestore();
  });
});

describe('freezing the stack', () => {
  const BEEF: Stack = {
    ...MILK,
    expiresOn: day(6),
    expiryKind: 'PERISHABLE_ESTIMATE',
    ifFrozenExpiresOn: day(90),
    ifFrozenExpiryKind: 'PERISHABLE_ESTIMATE',
  };

  it.each<{ why: string; open: Open; offered: boolean }>([
    { why: 'freezing keeps it longer', open: { stack: BEEF }, offered: true },
    { why: 'it freezes badly', open: { stack: MILK }, offered: false },
    {
      why: 'its date has passed',
      open: { stack: { ...BEEF, expiresOn: day(-1) } },
      offered: false,
    },
    {
      why: 'the person may only view',
      open: { stack: BEEF, membership: VIEWER },
      offered: false,
    },
  ])('is offered when $why: $offered', async ({ open, offered }) => {
    await openDetail(open);

    expect(screen.queryByTestId(pantryTestIDs.itemFreezeButton) !== null).toBe(
      offered,
    );
  });

  it('sends the move and is offered no more', async () => {
    const server = await openDetail({ stack: BEEF });

    fireEvent.press(screen.getByTestId(pantryTestIDs.itemFreezeButton));
    await server.receives(UpdatePantryItemDocument);

    expect(screen.queryByTestId(pantryTestIDs.itemFreezeButton)).toBeNull();
  });
});

// Still good vouches for a stack whose date has come: it moves on by the
// server's step, through the stock check's write.
describe('vouching for a stack past its date', () => {
  const YOGURT: Stack = {
    ...MILK,
    expiresOn: day(-2),
    expiryKind: 'LABEL',
    stillGoodStepDays: 4,
    stillGoodKind: 'PERISHABLE_ESTIMATE',
  };

  it.each<{ why: string; stack: Stack; offered: boolean }>([
    { why: 'its date has passed', stack: YOGURT, offered: true },
    {
      why: 'its date is ahead',
      stack: { ...YOGURT, expiresOn: day(2) },
      offered: false,
    },
    { why: 'it has no date', stack: MILK, offered: false },
    {
      why: 'the server gave no step',
      stack: { ...YOGURT, stillGoodStepDays: null, stillGoodKind: null },
      offered: false,
    },
  ])('is offered when $why: $offered', async ({ stack, offered }) => {
    await openDetail({ stack });

    expect(
      screen.queryByTestId(pantryTestIDs.itemStillGoodButton) !== null,
    ).toBe(offered);
  });

  it('is not offered with stock checks off', async () => {
    await openDetail({ stack: YOGURT, stockChecks: false });

    expect(screen.queryByTestId(pantryTestIDs.itemStillGoodButton)).toBeNull();
  });

  it('sends Still good on the household day, at the version seen', async () => {
    const server = await openDetail({
      stack: { ...YOGURT, version: 3 },
      server: holdingIt().answers(RecordPantryStockCheckDocument, {
        recordPantryStockCheck: null,
      }),
    });

    const asked = jest.spyOn(alertService, 'alert').mockImplementation();
    fireEvent.press(screen.getByTestId(pantryTestIDs.itemStillGoodButton));
    const yes = t('stillGood.confirm', { duration: '4 days' });
    asked.mock.lastCall?.[2]?.find(({ text }) => text === yes)?.onPress?.();
    await server.answered(RecordPantryStockCheckDocument);

    expect(server.requestsFor(RecordPantryStockCheckDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({
          pantryId: 'p1',
          today: TODAY,
          entries: [
            {
              pantryItemId: 'pi1',
              answer: 'STILL_GOOD',
              version: 3,
              stillGoodDays: 4,
            },
          ],
        }),
      }),
    ]);
  });
});

describe('what can be done to the stock', () => {
  it.each(JOBS)('opens $job from its name', async ({ button, asks }) => {
    await openDetail();

    fireEvent.press(screen.getByTestId(button));

    expect(asks()).toBeOnTheScreen();
  });

  it.each<{ why: string; stack: Stack; says: (string | null)[] }>([
    {
      why: 'none is left',
      stack: { ...MILK, quantity: 0 },
      says: [null, t('jobs.noneLeft'), t('jobs.noneLeft'), null],
    },
    {
      why: 'the server has not named its unit',
      stack: { ...MILK, madeHere: true },
      says: JOBS.map(() => t('jobs.notSavedYet')),
    },
  ])(
    'says which cannot be done, and why, while $why',
    async ({ stack, says }) => {
      await openDetail({ stack });

      expect(whatJobsSay()).toEqual(
        JOBS.map(({ job }, index) => [job, says[index]]),
      );
    },
  );
});

// Several parts each say how opened they are, and have a menu of their own.
describe('a stack in one part', () => {
  const ONE: PantryItemBatchSeed = { id: 'b1', quantity: 2, packageSize: null };
  const onThePart = [
    pantryTestIDs.itemOpenedTodayButton,
    pantryTestIDs.itemCorrectSizeButton,
  ];
  const JARS: Stack = { ...MILK, unit: { symbol: 'jar' } };

  it('is opened and sized from the page, with no list of parts', async () => {
    await openDetail({ stack: JARS, batches: [ONE] });

    for (const action of onThePart) {
      expect([action, headerAction(action) !== null]).toEqual([action, true]);
    }
    expect(shown('What you have')).toBe(false);
  });

  it('asks how many of its pieces were opened, and leaves the others sealed', async () => {
    const server = await openDetail({
      stack: { ...MILK, quantity: 6, unit: { symbol: 'pc' } },
      batches: [{ ...ONE, quantity: 6 }],
    });
    const opened = () => screen.getByTestId(pantryTestIDs.openedCount);
    const save = () =>
      userEvent
        .setup()
        .press(screen.getByTestId(pantryTestIDs.openedCountSave));

    pressHeaderAction(pantryTestIDs.itemOpenedTodayButton);
    expect(opened()).toHaveDisplayValue('6');
    fireEvent.changeText(opened(), '7');
    await save();
    expect(server.requestsFor(OpenPantryItemBatchDocument)).toEqual([]);

    fireEvent.changeText(opened(), '2');
    await save();
    await server.receives(OpenPantryItemBatchDocument);

    expect(server.requestsFor(OpenPantryItemBatchDocument)).toEqual([
      {
        input: expect.objectContaining({
          batchId: 'b1',
          quantity: { value: 2, unit: { id: unitIdOf('pc') } },
        }),
      },
    ]);
    expect(shown('What you have')).toBe(true);
  });

  it('leaves both to each part once there are two', async () => {
    await openDetail({ stack: JARS, batches: [ONE, { ...ONE, id: 'b2' }] });

    for (const action of onThePart) {
      expect([action, headerAction(action)]).toEqual([action, null]);
    }
    expect(shown('What you have')).toBe(true);
  });

  it.each([
    ['when it was opened', '2026-12-20T12:00:00Z', 'Opened Dec 20, 2026'],
    ['that it is part used where nobody said when', null, 'Part used'],
  ])('says %s under its name', async (_, openedAt, says) => {
    await openDetail({
      stack: JARS,
      batches: [{ ...ONE, isOpened: true, openedAt }],
    });

    expect(shown(says)).toBe(true);
  });
});

// A use from one part alone is part of stock tracking.
describe('using one part', () => {
  const TWO_BATCHES: PantryItemBatchSeed[] = [
    { id: 'b1', status: 'ACTIVE', quantity: 1 },
    { id: 'b2', status: 'ACTIVE', quantity: 1 },
  ];

  it.each([
    { tracking: 'on', stockChecks: true, offered: true },
    { tracking: 'off', stockChecks: false, offered: false },
  ])(
    'is offered on each part with stock tracking $tracking: $offered',
    async ({ stockChecks, offered }) => {
      await openDetail({ batches: TWO_BATCHES, stockChecks });

      expect(shown('What you have')).toBe(true);
      for (const { id } of TWO_BATCHES) {
        fireEvent.press(screen.getByTestId(pantryTestIDs.batchMenu(id)));
        expect(screen.queryByTestId(pantryTestIDs.batchUse(id)) !== null).toBe(
          offered,
        );
      }
      expect(screen.getAllByText('Throw this one out')).toHaveLength(2);
    },
  );
});

type HistoryRow = NonNullable<
  GetPantryItemQuery['pantryItem']
>['usageRecordsConnection']['edges'][number]['node'];

describe('its history', () => {
  /** A use of 1 L by the person signed in, unless said. */
  const line = (id: string, row: Partial<HistoryRow>) => ({
    node: {
      id,
      usedAt: '2026-12-28T12:00:00Z',
      purpose: UsagePurpose.General,
      quantityUsed: { value: 1, unitId: unitIdOf('L') },
      usedBy: { id: 'user-1' },
      adjustmentKind: null,
      adjustmentReason: null,
      notes: null,
      wasteReason: null,
      totalPrice: null,
      statedAmount: null,
      isEstimated: false,
      ...row,
    },
  });

  it('says what happened, who did it, what it cost and what they wrote', async () => {
    const server = holdingIt().answers(GetPantryItemDocument, {
      pantryItem: {
        id: 'pi1',
        version: 1,
        usageRecordsConnection: {
          totalCount: 4,
          edges: [
            line('counted', {
              purpose: UsagePurpose.Restock,
              adjustmentKind: AdjustmentKind.User,
              adjustmentReason: 'Count',
              notes: 'Count',
            }),
            line('bought', {
              purpose: UsagePurpose.Restock,
              totalPrice: {
                __typename: 'CurrencyAmount',
                amount: '3.49',
                currencyCode: 'USD',
              },
              notes: 'On sale',
            }),
            line('used', { usedBy: { __typename: 'User', id: 'user-2' } }),
            line('older', { purpose: UsagePurpose.Cooking }),
          ],
        },
      },
    });
    await openDetail({
      server,
      members: [{ userId: 'user-2', name: 'Ana' }],
    });

    expect(shown('Counted')).toBe(true);
    expect(shown('Count')).toBe(false);
    expect(shown('Bought')).toBe(true);
    expect(shown('$3.49')).toBe(true);
    expect(shown('On sale')).toBe(true);
    expect(shown('Dec 28, 2026 · You')).toBe(true);
    expect(shown('Dec 28, 2026 · Ana')).toBe(true);
    // The three newest; the rest are one tap away.
    expect(shown('Cooked')).toBe(false);
    expect(shown('See all')).toBe(true);
  });

  it('says part of a package in the pieces it holds, and whole ones as packages', async () => {
    const cartons = (value: number): HistoryRow['quantityUsed'] => ({
      __typename: 'Quantity',
      value,
      unitId: unitIdOf('carton'),
    });
    const server = holdingIt().answers(GetPantryItemDocument, {
      pantryItem: {
        id: 'pi1',
        version: 1,
        usageRecordsConnection: {
          totalCount: 2,
          edges: [
            line('counted', {
              quantityUsed: cartons(0.916666667),
              purpose: UsagePurpose.Restock,
              adjustmentKind: AdjustmentKind.User,
            }),
            line('bought', {
              quantityUsed: cartons(1),
              purpose: UsagePurpose.Restock,
            }),
          ],
        },
      },
    });
    await openDetail({
      server,
      stack: {
        name: 'Eggs',
        unit: { symbol: 'carton' },
        portionUnit: 'pc',
        portionsPerTrackingUnit: 12,
      },
    });

    expect(shown('+11 pc')).toBe(true);
    expect(shown('+1 carton')).toBe(true);
  });

  it('adds a change as its newest line once the server has taken it', async () => {
    const server = await openDetail({
      server: holdingIt()
        .answers(AdjustPantryItemQuantityDocument, {
          adjustPantryItemQuantity: {
            __typename: 'AdjustPantryItemQuantityPayload',
            pantryItem: { id: 'pi1', version: 2 },
          },
        })
        .holds(AdjustPantryItemQuantityDocument),
    });
    fireEvent.press(screen.getByTestId(pantryTestIDs.itemCountButton));
    fireEvent.changeText(screen.getByTestId(pantryTestIDs.countAmount), '1');
    fireEvent.press(screen.getByTestId(pantryTestIDs.countSave));
    await server.receives(AdjustPantryItemQuantityDocument);

    expect(server.requestsFor(GetPantryItemDocument)).toHaveLength(1);

    server.answers(GetPantryItemDocument, {
      pantryItem: {
        id: 'pi1',
        version: 2,
        usageRecordsConnection: {
          totalCount: 1,
          edges: [
            line('counted', {
              purpose: UsagePurpose.Adjustment,
              adjustmentKind: AdjustmentKind.User,
            }),
          ],
        },
      },
    });
    await server.release(AdjustPantryItemQuantityDocument);
    await server.answered(GetPantryItemDocument, 2);

    expect(shown('Counted')).toBe(true);
  });
});

describe('recipes to try', () => {
  it('shows the recipes that use the item', async () => {
    await openDetail();

    expect(shown('Recipes with Milk')).toBe(true);
  });
});

describe('nutrition', () => {
  it("shows the stack's own facts as its nutrition", async () => {
    await openDetail({ stack: { ...MILK, nutrition: { calories: 64 } } });

    expect(shown(t('pantryItemDetail.nutrition'))).toBe(true);
    expect(shown('64')).toBe(true);
  });

  it("titles a concept's values as typical, in the app's language", async () => {
    await openDetail({
      stack: {
        ...MILK,
        nutrition: {
          calories: 64,
          typicalOf: 'milk',
          typicalNames: { es: 'leche' },
        },
      },
    });

    expect(shown(t('labels.typicalFor', { concept: 'milk' }))).toBe(true);
    expect(shown(t('pantryItemDetail.nutrition'))).toBe(false);
    await inLanguage('es', () => {
      expect(shown(t('labels.typicalFor', { concept: 'leche' }))).toBe(true);
    });
  });
});

describe('photos', () => {
  /** The household's own photo in use, one of the item's when `photoId` says. */
  const usingPhoto = (photoId: string | null): Stack => ({
    image: {
      entryImage: {
        url: `https://cdn.test/${photoId ?? 'own'}.jpg`,
        source: 'HOUSEHOLD',
      },
    },
    entryPhotoId: photoId,
  });
  const PUBLIC_PHOTO: Stack = {
    canSuggest: true,
    image: { originalUrl: 'https://cdn.test/milk.jpg' },
  };

  it.each<{ why: string; stack: Stack; offered: boolean }>([
    {
      why: "a public catalog item's photo",
      stack: { ...MILK, ...PUBLIC_PHOTO },
      offered: true,
    },
    {
      // The household's own upload is nobody else's to review.
      why: "the household's own upload over it",
      stack: {
        ...MILK,
        ...PUBLIC_PHOTO,
        image: { ...PUBLIC_PHOTO.image, ...usingPhoto(null).image },
      },
      offered: false,
    },
    {
      why: 'an item with no photo',
      stack: { ...MILK, canSuggest: true },
      offered: false,
    },
  ])('offers a report on $why: $offered', async ({ stack, offered }) => {
    await openDetail({ stack });

    expect(headerAction(pantryTestIDs.itemReportPhotoButton) !== null).toBe(
      offered,
    );
  });

  it.each([
    { photos: ['front', 'back'], offered: true },
    { photos: ['front'], offered: false },
  ])(
    'offers an item photo while one other than the one in use exists: $photos',
    async ({ photos, offered }) => {
      await openDetail({ stack: { ...MILK, photos, ...usingPhoto('front') } });

      pressHeaderAction(catalogTestIDs.entryPhotoChangeButton);
      await act(() => Promise.resolve());

      expect(screen.getByTestId(catalogTestIDs.entryPhotoSheet)).toBeVisible();
      expect(
        screen.queryByTestId(catalogTestIDs.entryPhotoPickItemPhoto) !== null,
      ).toBe(offered);
    },
  );
});

// The server values the REMAINING stock; the batches only decide the labels.
describe('what the stock cost', () => {
  const batch = (
    id: string,
    quantity: number,
    costPerUnit: number | null,
    totalCost: number | null = null,
    createdAt = '2026-08-01T00:00:00Z',
  ): PantryItemBatchSeed => ({
    id,
    quantity,
    costPerUnit: costPerUnit === null ? null : usd(costPerUnit),
    totalCost: totalCost === null ? null : usd(totalCost),
    createdAt,
    purchasedOn: totalCost === null ? null : createdAt,
  });

  it('labels a restocked rate as an average, and names the last purchase', async () => {
    await openDetail({
      stack: {
        ...MILK,
        quantity: 8,
        costPerUnit: usd(0.74),
        totalCost: usd(5.95),
      },
      batches: [
        batch('b1', 5, 0.59, 2.95),
        batch('b2', 3, 1, 3, '2026-08-31T00:00:00Z'),
      ],
    });

    expect(shown('Avg cost/unit')).toBe(true);
    expect(shown('$0.74')).toBe(true);
    expect(shown('$5.95')).toBe(true);
    expect(shown('Last purchase')).toBe(true);
  });

  it('reads a single purchase plainly', async () => {
    await openDetail({
      stack: {
        ...MILK,
        quantity: 5,
        costPerUnit: usd(0.59),
        totalCost: usd(2.95),
      },
      batches: [batch('b1', 5, 0.59, 2.95)],
    });

    expect(shown('Cost/unit')).toBe(true);
    expect(shown('Avg cost/unit')).toBe(false);
  });

  it('hides a rate diluted by stock with no recorded cost', async () => {
    await openDetail({
      stack: {
        ...MILK,
        quantity: 8,
        costPerUnit: usd(0.37),
        totalCost: usd(2.95),
      },
      batches: [batch('paid', 5, 0.59, 2.95), batch('gifted', 3, null)],
    });

    expect(shown('Stock value')).toBe(true);
    expect(shown('$0.37')).toBe(false);
  });

  it('shows no money rows when nothing left has a known cost', async () => {
    await openDetail({
      stack: { ...MILK, costPerUnit: null, totalCost: null },
      batches: [batch('b1', 5, null)],
    });

    expect(shown('Cost/unit')).toBe(false);
    expect(shown('Stock value')).toBe(false);
  });
});

// The weights read in the user's system by the API's own readings, whatever
// unit the stack stores them in.
describe('weights in the user’s unit system', () => {
  type Figure = [number, string];

  /** The milk sized `value` `stored` a package, read so in each system. */
  const weighed = (
    value: number,
    stored: string,
    [metricValue, metricUnit]: Figure,
    [imperialValue, imperialUnit]: Figure,
  ): Stack => ({
    ...MILK,
    netWeight: value,
    netWeightUnit: { symbol: stored, type: 'WEIGHT' },
    packageSize: {
      value,
      unit: stored,
      type: 'WEIGHT',
      metric: { value: metricValue, unit: metricUnit },
      imperial: { value: imperialValue, unit: imperialUnit },
    },
  });

  it.each([
    { stored: 'g', value: 1360.78 },
    { stored: 'oz', value: 48 },
  ])(
    'reads a size stored in $stored as pounds for an imperial user',
    async ({ stored, value }) => {
      await openDetail({
        readsIn: 'IMPERIAL',
        stack: weighed(value, stored, [1.36, 'kg'], [3, 'lb']),
      });

      expect(shown('3 lb')).toBe(true);
    },
  );

  it('reads it in kilograms for a metric user', async () => {
    await openDetail({
      readsIn: 'METRIC',
      stack: weighed(1360.78, 'g', [1.36, 'kg'], [3, 'lb']),
    });

    expect(shown('1.36 kg')).toBe(true);
  });

  it('follows a change of setting at once, with no request for it', async () => {
    const server = await openDetail({
      readsIn: 'IMPERIAL',
      stack: weighed(1360.78, 'g', [1.36, 'kg'], [3, 'lb']),
    });
    expect(shown('3 lb')).toBe(true);
    const asked = server.received.length;

    act(() => seedDevice(anAccount({ readsIn: 'METRIC', pricesOn: true })));

    expect(shown('1.36 kg')).toBe(true);
    expect(server.received).toHaveLength(asked);
  });

  // A "6.35 oz (180 g)" can reads each system in the label's own figure.
  it.each<{ readsIn: ReadingSystem; text: string }>([
    { readsIn: 'IMPERIAL', text: '6.35 oz' },
    { readsIn: 'METRIC', text: '180 g' },
  ])(
    'reads a declared can in $readsIn as its label does',
    async ({ readsIn, text }) => {
      await openDetail({
        readsIn,
        stack: weighed(180, 'g', [180, 'g'], [6.35, 'oz']),
      });

      expect(shown(text)).toBe(true);
    },
  );

  it('reads what it holds in the user’s system, not in stored grams', async () => {
    await openDetail({
      readsIn: 'IMPERIAL',
      stack: {
        ...MILK,
        quantity: 907.18,
        unit: { symbol: 'g', type: 'WEIGHT' },
        amountLeft: {
          value: 907.18,
          unit: 'g',
          type: 'WEIGHT',
          metric: { value: 907.18, unit: 'g' },
          imperial: { value: 2, unit: 'lb' },
        },
      },
    });

    expect(shown('2 lb')).toBe(true);
    expect(shown('907.18 g')).toBe(false);
  });
});
