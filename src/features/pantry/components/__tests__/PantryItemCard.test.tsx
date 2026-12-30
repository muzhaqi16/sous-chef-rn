'use no memo';
import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { anAccount, type AccountSeed } from '#/test-utils/builders/account';
import { theReference } from '#/test-utils/builders/reference';
import {
  aPantry,
  aPantryItem,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import { Button } from '#components/molecules/Button';
import {
  CreatePantryItemUsageDocument,
  UpdatePantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import { useUpdatePantryItem } from '#features/pantry/offline/pantryData';
import { changeLanguage, translateIn } from '#i18n';
import { toDateKey } from '#domain/dateKey';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { lightTheme } from '#theme/themes';
import { useRecordPantryUsage } from '../../hooks/mutations/useRecordPantryUsage';
import {
  PantryActionsProvider,
  type PantryItemActions,
} from '../PantryActionsContext';
import { PantryItemCard } from '../PantryItemCard';

const t = translateIn('pantry');

const defaultActions = {
  onItemPress: jest.fn(),
  onItemEdit: jest.fn(),
};

/** What holds the row's accessibility actions, which a swipe offers too. */
const actionsHostOf = () => {
  let node = screen.getByText('Milk').parent;
  while (node && !node.props.accessibilityActions) node = node.parent;
  return node;
};
const actionsHost = () => {
  const host = actionsHostOf();
  if (!host) throw new Error('the row offers no actions');
  return host;
};
const rowActions = (): string[] =>
  (actionsHostOf()?.props.accessibilityActions ?? []).map(
    (action: { name: string }) => action.name,
  );

const photo = () => screen.queryByTestId(pantryTestIDs.itemPhoto('pantry-1'));

const inDays = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return toDateKey(date);
};

type Stack = Omit<PantryItemSeed, 'id'>;

/** Two gallons of milk. */
const MILK: Stack = {
  name: 'Milk',
  quantity: 2,
  unit: { symbol: 'gal', type: 'VOLUME' },
};

/** At its minimum. */
const LOW: Stack = { quantity: 2, minQuantity: 2 };

/** Stack `pantry-1` in a pantry the device holds. */
const held = (stack: Stack = {}) =>
  aPantry({
    id: 'p1',
    items: [aPantryItem({ id: 'pantry-1', ...MILK, ...stack })],
  });

function renderCard(
  stack: Stack = {},
  {
    actions = defaultActions,
    account,
    server = new EdgeServer(),
  }: {
    actions?: PantryItemActions;
    account?: AccountSeed;
    server?: EdgeServer;
  } = {},
) {
  return renderOnDevice(
    <PantryActionsProvider actions={actions}>
      <PantryItemCard pantryItemId="pantry-1" />
    </PantryActionsProvider>,
    {
      seed: account ? [anAccount(account), held(stack)] : [held(stack)],
      link: server.link,
    },
  );
}

type StackWrites = ReturnType<typeof useUpdatePantryItem> &
  ReturnType<typeof useRecordPantryUsage>;

let sending: Promise<unknown> = Promise.resolve();

/** The card, beside a control that makes `change` to its stack. */
function Changing({
  change,
}: {
  change: (writes: StackWrites) => Promise<unknown>;
}) {
  const writes = { ...useUpdatePantryItem(), ...useRecordPantryUsage() };
  return (
    <PantryActionsProvider actions={defaultActions}>
      <PantryItemCard pantryItemId="pantry-1" />
      <Button
        title="Change"
        onPress={() => {
          sending = change(writes);
        }}
      />
    </PantryActionsProvider>
  );
}

/** The person makes `change` while the transport fails: it waits in the queue. */
async function changeOffline(
  change: (writes: StackWrites) => Promise<unknown>,
  seed: Seed[] = [],
) {
  const lost = new NetworkRequestError('Network request failed');
  const server = new EdgeServer()
    .fails(UpdatePantryItemDocument, lost)
    .fails(CreatePantryItemUsageDocument, lost);
  renderOnDevice(<Changing change={change} />, {
    seed: [anAccount(), held(), ...seed],
    link: server.link,
    realLinks: true,
  });
  fireEvent.press(screen.getByText('Change'));
  await act(async () => {
    await sending;
  });
}

describe('PantryItemCard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders item name', () => {
    renderCard();
    expect(screen.getByText('Milk')).toBeTruthy();
  });

  it('renders quantity in right slot', () => {
    renderCard();
    expect(screen.getByText('2 gal')).toBeTruthy();
  });

  it('shows the stack as the server shows it: 12 pc as 1 doz', () => {
    renderCard({
      quantity: 12,
      unit: { symbol: 'pc' },
      amountLeft: { value: 1, unit: 'doz' },
    });
    expect(screen.getByText('1 doz')).toBeTruthy();
    expect(screen.queryByText('12 pc')).toBeNull();
  });

  it('renders custom storage location when provided', () => {
    renderCard({ storageLocation: 'Kitchen Cabinet' });
    expect(screen.getByText('Kitchen Cabinet')).toBeTruthy();
  });

  it('shows the storage location whether or not there is an expiry', () => {
    renderCard({ storageLocation: 'Freezer' });
    expect(screen.getByText('Freezer')).toBeTruthy();
  });

  it('keeps every slot with its own owner when several values compete', () => {
    renderCard({ expiresOn: inDays(3), storageLocation: 'Freezer' });
    // The status slot takes the expiry and the location keeps its own.
    expect(screen.getAllByText(/day/i).length).toBeGreaterThan(0);
    expect(screen.getByText('Freezer')).toBeTruthy();
  });

  it('does not render default storage tab labels as location', () => {
    renderCard({ storageLocation: null });
    expect(screen.queryByText('Fridge')).toBeNull();
    expect(screen.queryByText('Freezer')).toBeNull();
    expect(screen.queryByText('Pantry')).toBeNull();
  });

  // The image placeholder is an icon: derived by RNGH's button, its glyph
  // led the label.
  it('names the row by what it shows, in reading order', () => {
    renderCard({ quantity: 0, storageLocation: 'Kitchen Cabinet' });
    expect(
      screen.getByLabelText('Milk, Out of stock, 0 gal, Kitchen Cabinet'),
    ).toBeTruthy();
  });

  it('renders "Out of stock" text when quantity is zero', () => {
    renderCard({ quantity: 0 });
    expect(screen.getByText('Out of stock')).toBeTruthy();
  });

  it('renders expiration text when expiresOn is set', () => {
    renderCard({ expiresOn: inDays(3) });
    expect(screen.getByText('Expires in 3 days')).toBeTruthy();
  });

  // A compiled row re-runs a label helper only when one of its arguments
  // changes, so the helper takes the row's own `t`.
  it('re-reads its expiry text when the language changes', async () => {
    renderCard({ expiresOn: inDays(3) });
    expect(screen.getByText('Expires in 3 days')).toBeTruthy();

    await act(() => changeLanguage('es'));
    const inSpanish = screen.queryByText('Caduca en 3 días');
    await act(() => changeLanguage('en'));

    expect(inSpanish).toBeTruthy();
  });

  // The row shows a date the badge counts; past its window a date is noise.
  it.each([
    [7, 'Expires in 7 days'],
    [8, null],
    [113, null],
  ])('a date %i days away reads %s', (days, shown) => {
    renderCard({ expiresOn: inDays(days) });
    expect(screen.queryByText(/day/i)?.props.children ?? null).toBe(shown);
  });

  it('leads with the item photo', () => {
    renderCard({ image: { originalUrl: 'https://example.com/milk.jpg' } });
    expect(photo()).toHaveProp('source', {
      uri: 'https://example.com/milk.jpg',
    });
  });

  // The household overrides the item photo on its own entries.
  it("shows the household's photo over the catalog's", () => {
    renderCard({
      image: {
        originalUrl: 'https://example.com/catalog-milk.jpg',
        entryImage: {
          url: 'https://example.com/our-milk.jpg',
          source: 'HOUSEHOLD',
        },
      },
    });
    expect(photo()).toHaveProp('source', {
      uri: 'https://example.com/our-milk.jpg',
    });
  });

  // Its photo or nothing: no placeholder tile, no stand-in icon.
  it('shows nothing in place of a photo it does not have', () => {
    renderCard();
    expect(photo()).not.toBeOnTheScreen();
  });

  it('opens its detail on a press', () => {
    renderCard();

    fireEvent.press(screen.getByText('Milk'));

    expect(defaultActions.onItemPress).toHaveBeenCalledWith('pantry-1');
  });

  const EVERY_ACTION = {
    onItemEdit: jest.fn(),
    onItemConsume: jest.fn(),
    onItemWaste: jest.fn(),
    onItemRestock: jest.fn(),
    onItemFixCount: jest.fn(),
    onItemFreeze: jest.fn(),
    onItemStillGood: jest.fn(),
    onItemDelete: jest.fn(),
  };
  /** Held, a day past its date asks whether it is still good. */
  const DUE: Stack = {
    expiresOn: inDays(-1),
    expiryKind: 'LABEL',
    stillGoodStepDays: 4,
    stillGoodKind: 'PERISHABLE_ESTIMATE',
  };
  it.each([
    { offers: 'nothing the screen does not allow', actions: {}, names: [] },
    {
      offers: 'all the screen allows',
      actions: EVERY_ACTION,
      names: ['consume', 'waste', 'restock', 'edit', 'delete'],
    },
    {
      offers: 'no use of food that has run out, and its count to put right',
      stack: { ...DUE, quantity: 0 },
      actions: EVERY_ACTION,
      names: ['restock', 'fixCount', 'edit', 'delete'],
    },
  ])('offers $offers', ({ stack, actions, names }) => {
    renderCard(stack, { actions: { onItemPress: jest.fn(), ...actions } });

    expect(rowActions()).toEqual(names);
  });

  it('runs a row action on this stack', () => {
    const onItemRestock = jest.fn();
    renderCard({}, { actions: { onItemPress: jest.fn(), onItemRestock } });

    fireEvent(actionsHost(), 'accessibilityAction', {
      nativeEvent: { actionName: 'restock' },
    });

    expect(onItemRestock).toHaveBeenCalledWith('pantry-1');
  });

  it('puts its food on a shopping list, where the screen offers it', () => {
    const onItemAddToList = jest.fn();
    renderCard({}, { actions: { onItemPress: jest.fn(), onItemAddToList } });

    fireEvent.press(screen.getByLabelText(t('labels.addToShoppingList')));

    expect(onItemAddToList).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'pantry-1', name: 'Milk' }),
    );
  });

  it('says a row with a write waiting to reach the server is syncing', async () => {
    await changeOffline(({ updatePantryItem }) =>
      updatePantryItem('pantry-1', { storageNotes: 'Top shelf' }),
    );

    expect(screen.getByText(t('status.syncing'))).toBeVisible();
  });

  // USE-05 offline: only the server turns 4 oz into the stack's pounds, so the
  // row shows the use as entered, waiting, and moves no stock.
  it('shows a queued use only the server can convert as the amount entered', async () => {
    await changeOffline(
      ({ recordUsage }) =>
        recordUsage({
          pantryItemId: 'pantry-1',
          quantity: 4,
          usageUnitId: 'unit-oz',
          usage: { purpose: 'COOKING' },
          fallback: '',
        }),
      [
        theReference({
          units: [{ id: 'unit-oz', name: 'oz', symbol: 'oz', type: 'WEIGHT' }],
        }),
      ],
    );

    expect(
      screen.getByText(t('pantryScreen.pendingAmount', { amount: '4 oz' })),
    ).toBeVisible();
  });

  describe('row status', () => {
    // The status line is the row's only status signal; its tone is its colour.
    const TONE_COLOR = {
      warning: lightTheme.colors.warning,
      error: lightTheme.colors.error,
      info: lightTheme.colors.info,
      neutral: lightTheme.colors.textSecondary,
    };
    const statusLine = () =>
      screen.queryByTestId(pantryTestIDs.itemStatus('pantry-1'));
    const readsIn = (tone: keyof typeof TONE_COLOR) =>
      expect(statusLine()).toHaveStyle({ color: TONE_COLOR[tone] });

    // The header badge counts today through seven days on; a row it counts
    // must be marked, and one it does not count shows no date.
    it.each([
      [0, 'warning'],
      [5, 'warning'],
      [7, 'warning'],
      [-1, 'error'],
    ] as const)(
      'an item expiring in %s days reads in the %s tone',
      (days, tone) => {
        renderCard({ expiresOn: inDays(days) });
        readsIn(tone);
      },
    );

    const freezable = (days: number): Stack => ({
      expiresOn: inDays(days),
      expiryKind: 'PERISHABLE_ESTIMATE',
      ifFrozenExpiresOn: inDays(90),
      ifFrozenExpiryKind: 'PERISHABLE_ESTIMATE',
    });

    it.each([
      { food: 'beef with 2 days left', stack: freezable(2), suggested: true },
      { food: 'beef with 4 days left', stack: freezable(4), suggested: false },
      {
        food: 'cucumbers, which freeze badly',
        stack: { ...freezable(2), ifFrozenExpiresOn: null },
        suggested: false,
      },
    ])(
      'suggests and offers freezing $food: $suggested',
      ({ stack, suggested }) => {
        const onItemFreeze = jest.fn();
        renderCard(stack, { actions: { ...defaultActions, onItemFreeze } });

        const tip = t('freeze.suggestion', { duration: '3 months' });
        expect(screen.queryByText(tip) !== null).toBe(suggested);
        expect(screen.queryByLabelText(new RegExp(tip)) !== null).toBe(
          suggested,
        );
        expect(rowActions().includes('freeze')).toBe(suggested);
      },
    );

    it.each([
      { days: -1, quantity: 1, step: 4, offered: true },
      { days: 0, quantity: 1, step: 4, offered: false },
      { days: -1, quantity: 0, step: 4, offered: false },
      { days: -1, quantity: 1, step: null, offered: false },
    ])(
      'offers Still good $days days from its date, holding $quantity, step $step: $offered',
      ({ days, quantity, step, offered }) => {
        renderCard(
          {
            expiresOn: inDays(days),
            expiryKind: 'LABEL',
            quantity,
            stillGoodStepDays: step,
            stillGoodKind: step === null ? null : 'PERISHABLE_ESTIMATE',
          },
          { actions: { ...defaultActions, onItemStillGood: jest.fn() } },
        );
        expect(rowActions().includes('stillGood')).toBe(offered);
      },
    );

    it('marks no item expiring past the badge window', () => {
      renderCard({ expiresOn: inDays(8) });
      expect(statusLine()).not.toBeOnTheScreen();
    });

    it('shows no status line when nothing is due and stock is fine', () => {
      renderCard({ expiresOn: inDays(30) });
      expect(statusLine()).not.toBeOnTheScreen();
    });

    it('marks a low item and says so', () => {
      renderCard({ ...LOW });
      readsIn('info');
      expect(screen.getByText('Running low')).toBeTruthy();
    });

    it('lets expiry outrank low stock', () => {
      renderCard({ ...LOW, expiresOn: inDays(2) });
      readsIn('warning');
      expect(screen.queryByText('Running low')).toBeNull();
    });

    it('asks for a check, never "expired", on flour past its long-life estimate', () => {
      renderCard({
        expiresOn: inDays(-21),
        expiryKind: 'LONG_LIFE_ESTIMATE',
      });
      expect(screen.getByText(t('labels.expiryDueCheck'))).toBeTruthy();
      expect(screen.queryByText(/expired/i)).toBeNull();
      readsIn('neutral');
    });

    it('shows nothing for flour nearing its long-life estimate', () => {
      renderCard({ expiresOn: inDays(5), expiryKind: 'LONG_LIFE_ESTIMATE' });
      expect(screen.queryByText(/day/i)).toBeNull();
    });

    it('warns of chicken on its perishable estimate, as an estimate', () => {
      renderCard({ expiresOn: inDays(0), expiryKind: 'PERISHABLE_ESTIMATE' });
      expect(screen.getByText(t('labels.mayExpireSoon'))).toBeTruthy();
      readsIn('warning');
    });

    it('reads yogurt past its label date as expired', () => {
      renderCard({ expiresOn: inDays(-1), expiryKind: 'LABEL' });
      expect(screen.getByText('Expired 1 day ago')).toBeTruthy();
      readsIn('error');
    });

    it('says running low over a check, never over an alerting date', () => {
      renderCard({
        ...LOW,
        expiresOn: inDays(-21),
        expiryKind: 'LONG_LIFE_ESTIMATE',
      });
      expect(screen.getByText('Running low')).toBeTruthy();
    });

    it('reads an empty stack as out of stock whatever its date or minimum', () => {
      renderCard({ quantity: 0, minQuantity: 2, expiresOn: inDays(-3) });
      readsIn('info');
      expect(screen.getByText('Out of stock')).toBeTruthy();
    });
  });

  // The server reads what is left in each unit system; the row shows the
  // person's. Which system SYSTEM means on a device: `measure.test.ts`.
  describe('the held amount in the user’s unit system', () => {
    const honey: Stack = {
      quantity: 1360.78,
      unit: { symbol: 'g', type: 'WEIGHT' },
      amountLeft: {
        value: 1360.78,
        unit: 'g',
        type: 'WEIGHT',
        metric: { value: 1.36, unit: 'kg' },
        imperial: { value: 3, unit: 'lb' },
      },
    };

    it('reads it in pounds for an imperial reader', () => {
      renderCard(honey, { account: { readsIn: 'IMPERIAL' } });
      expect(screen.getByText('3 lb')).toBeTruthy();
    });

    it('reads it in kilograms for a metric user', () => {
      renderCard(honey, { account: { readsIn: 'METRIC' } });
      expect(screen.getByText('1.36 kg')).toBeTruthy();
    });

    // The settings screen writes the change to the account's row at once,
    // offline too; the row follows it with nothing fetched.
    it('follows a change of setting at once, with no request', () => {
      const server = new EdgeServer();
      renderCard(honey, { account: { readsIn: 'IMPERIAL' }, server });
      expect(screen.getByText('3 lb')).toBeTruthy();

      act(() => {
        seedDevice(anAccount({ readsIn: 'METRIC' }));
      });

      expect(screen.getByText('1.36 kg')).toBeTruthy();
      expect(server.received).toEqual([]);
    });
  });
});
