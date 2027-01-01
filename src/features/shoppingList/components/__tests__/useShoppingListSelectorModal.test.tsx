import React, { useEffect } from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import {
  answerReach,
  answerScope,
  reachRead,
} from '#/test-utils/builders/feed';
import { aHome } from '#/test-utils/builders/home';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import type { Seed } from '#/test-utils/builders/seed';
import { withDeadline } from '#/test-utils/cacheWaits';
import { useStore } from '#store';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import {
  CollaboratorRole,
  ErrorCode,
  ErrorDisposition,
  ListStatus,
  SyncScopeKind,
} from '#graphql/generated/schemaTypes';
import {
  TabBarActionsProvider,
  useTabBarState,
} from '#context/TabBarActionsContext';
import {
  BulkDeleteShoppingListsDocument,
  DeleteShoppingListDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { GetPendingListInvitesDocument } from '#features/shoppingList/hooks/usePendingListInvites.generated';
import { AcceptShoppingListInviteDocument } from '#features/shoppingList/graphql/collaboration.generated';
import { GoneOffer } from '#features/pantry/ui/GoneOffer';
import type { ListStockCheckSource } from '#features/shoppingList/context/ListStockCheckContext';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { ShoppingListMain } from '#features/shoppingList/screens/ShoppingListMain';

const t = translateIn('shoppingList');

const ME = 'user-1';
const ALEX = 'user-2';
const ALEX_OWNS = { id: ALEX, name: 'Alex' };

/** My own list, five lines of which two are done. */
const GROCERIES = aShoppingList({
  id: 'list-1',
  name: 'Groceries',
  owner: { id: ME, name: 'Sam' },
  lines: [
    aListLine({ id: 'line-1', name: 'Milk' }),
    aListLine({ id: 'line-2', name: 'Eggs' }),
    aListLine({ id: 'line-3', name: 'Bread' }),
    aListLine({ id: 'line-4', name: 'Oats', bought: true }),
    aListLine({ id: 'line-5', name: 'Rice', bought: true }),
  ],
});
/** Alex's list in our home, which as a member I may not delete. */
const PARTY = aShoppingList({
  id: 'list-2',
  name: 'Party',
  home: { id: 'h1', name: 'Family Home' },
  owner: ALEX_OWNS,
});
/** Alex's list in a home I run, which I may delete. */
const CAMPING = aShoppingList({
  id: 'list-3',
  name: 'Camping',
  home: { id: 'h2', name: 'Cabin' },
  owner: ALEX_OWNS,
});
/** Two of my own, one completed and one archived. */
const PICNIC = aShoppingList({
  id: 'list-4',
  name: 'Picnic',
  owner: { id: ME, name: 'Sam' },
  status: ListStatus.Completed,
  completedAt: '2026-12-20T12:00:00.000Z',
});
const ROAD_TRIP = aShoppingList({
  id: 'list-5',
  name: 'Road trip',
  owner: { id: ME, name: 'Sam' },
  status: ListStatus.Archived,
});
/** A home I am a member of, and one I run. */
const HOMES = [
  aHome({ id: 'h1', name: 'Family Home', role: 'MEMBER' }),
  aHome({ id: 'h2', name: 'Cabin', role: 'ADMIN' }),
];

/** Whether the shell's overlay is up, as the tab bar reads it. */
const shell: { overlayOpen?: boolean } = {};
function OverlayProbe() {
  const { isOverlayOpen } = useTabBarState();
  useEffect(() => {
    shell.overlayOpen = isOverlayOpen;
  });
  return null;
}

/** Kim's invitation to her Holiday list. */
const HOLIDAY_INVITE = {
  id: 'inv-1',
  role: CollaboratorRole.Editor,
  inviterName: 'Kim',
  shoppingList: { id: 'list-9', name: 'Holiday' },
};

/** The list it joins, which only the server holds until then. */
const HOLIDAY = aShoppingList({
  id: 'list-9',
  name: 'Holiday',
  owner: { id: 'user-3', name: 'Kim' },
});

/** How the server answers the switcher's writes. */
type Answer = (server: EdgeServer) => EdgeServer;

/** No plan made these lists on this device. */
const NothingLeftOff = () => null;
const NothingToCheck: ListStockCheckSource = ({ children }) => children(null);

/** The list tab, on Groceries, its switcher opened. */
async function openSwitcher(
  answer: Answer = server => server,
  invites: readonly (typeof HOLIDAY_INVITE)[] = [],
  lists: readonly Seed[] = [GROCERIES, PARTY, CAMPING],
) {
  const server = answer(
    new EdgeServer().answers(GetPendingListInvitesDocument, {
      me: {
        __typename: 'User',
        id: ME,
        pendingShoppingListInvitesConnection: {
          edges: invites.map(node => ({ node })),
        },
      },
    }),
  );
  renderOnDevice(
    <TabBarActionsProvider>
      <OverlayProbe />
      <ShoppingListMain
        AddOffer={GoneOffer}
        LeftOff={NothingLeftOff}
        StockCheck={NothingToCheck}
      />
    </TabBarActionsProvider>,
    {
      screens: { ListSettings: standIn, ShareList: standIn },
      seed: [...HOMES, ...lists],
      link: server.link,
      feed: true,
    },
  );
  fireEvent.press(screen.getByTestId(shoppingListTestIDs.listSelectorButton));
  // Asked for as the switcher opens.
  await server.answered(GetPendingListInvitesDocument);
  return server;
}

/** Presses `label` on the last alert raised, as the person answers it. */
function answerAlert(label: string) {
  const [, , buttons] = jest.mocked(alertService.alert).mock.calls.at(-1) ?? [];
  const button = buttons?.find(candidate => candidate.text === label);
  if (!button?.onPress) throw new Error(`no ${label} on the last alert`);
  button.onPress();
}

/** A list's row in the switcher; the one on screen is the header's title too. */
function row(name: string) {
  const match = screen.getAllByText(name).at(-1);
  if (!match) throw new Error(`no row named ${name}`);
  return match;
}

const deleted = (count: number) =>
  t('shoppingListSelector.deletedToast', { count });

beforeEach(() => {
  jest.clearAllMocks();
  shell.overlayOpen = undefined;
  useStore.setState({
    user: {
      id: ME,
      email: 'sam@example.com',
      isEmailVerified: true,
      isOnboarded: true,
    },
    selectedShoppingListId: 'list-1',
    isOnline: true,
    apiReachable: true,
  });
});

describe('the switcher', () => {
  it('groups personal lists apart from each home’s', async () => {
    await openSwitcher();

    expect(
      screen.getByText(t('shoppingListSelector.personalLists')),
    ).toBeTruthy();
    expect(screen.getByText('Family Home')).toBeTruthy();
    expect(screen.getByText('Cabin')).toBeTruthy();
  });

  it('says who shared a list, and what is left on one with lines', async () => {
    await openSwitcher();

    expect(
      screen.getAllByText(t('shoppingListSelector.sharedBy', { name: 'Alex' })),
    ).toHaveLength(2);
    expect(
      screen.queryByText(t('shoppingListSelector.sharedBy', { name: 'Sam' })),
    ).not.toBeOnTheScreen();
    expect(
      screen.getByText(
        t('shoppingListSelector.itemsRemaining', { remaining: 3, total: 5 }),
      ),
    ).toBeTruthy();
    expect(
      screen.queryByText(
        t('shoppingListSelector.itemsRemaining', { remaining: 0, total: 0 }),
      ),
    ).not.toBeOnTheScreen();
  });

  it('switches to the list picked', async () => {
    await openSwitcher();

    fireEvent.press(row('Party'));

    expect(useStore.getState().selectedShoppingListId).toBe('list-2');
  });

  it('switches to no section header', async () => {
    await openSwitcher();

    fireEvent.press(screen.getByText('Family Home'));

    expect(useStore.getState().selectedShoppingListId).toBe('list-1');
  });

  it('makes a new list, closing itself first', async () => {
    await openSwitcher();
    expect(shell.overlayOpen).toBe(true);

    fireEvent.press(screen.getByText(t('labels.create')));

    expect(shell.overlayOpen).toBe(false);
    expect(screen.getByText(standInText('ListSettings'))).toBeVisible();
  });

  it.each([
    [
      'shares',
      t('shoppingListSelector.shareCurrentList'),
      standInText('ShareList', { listId: 'list-1' }),
    ],
    [
      'sets up',
      t('shoppingListSelector.listSettings'),
      standInText('ListSettings', { listId: 'list-1' }),
    ],
  ])('%s the list on screen', async (_what, label, opened) => {
    await openSwitcher();

    fireEvent.press(screen.getByText(label));

    expect(screen.getByText(opened)).toBeVisible();
  });
});

describe('the archived lists in the switcher', () => {
  const heading = (count: number) =>
    screen.getByRole('button', {
      name: t('shoppingListSelector.archivedLists', { count }),
    });

  it('are a closed group below the rest, which opens to view one', async () => {
    await openSwitcher(undefined, [], [GROCERIES, PICNIC, ROAD_TRIP]);
    expect(heading(2)).toBeCollapsed();
    expect(screen.queryByText('Picnic')).not.toBeOnTheScreen();

    fireEvent.press(heading(2));

    expect(heading(2)).toBeExpanded();
    expect(
      screen.getByText(
        t('shoppingListSelector.completedOn', { date: 'Dec 20, 2026' }),
      ),
    ).toBeVisible();
    expect(
      screen.getByText(t('shoppingListScreens.listStatusArchived')),
    ).toBeVisible();
    fireEvent.press(row('Picnic'));

    expect(useStore.getState().selectedShoppingListId).toBe('list-4');
  });

  it('are open already with no list to shop from', async () => {
    await openSwitcher(undefined, [], [PICNIC]);

    expect(heading(1)).toBeExpanded();
    expect(row('Picnic')).toBeVisible();
  });
});

describe('an invitation in the switcher', () => {
  it('opens the list once accepted', async () => {
    const reached = [
      { kind: SyncScopeKind.Home, id: 'h1' },
      { kind: SyncScopeKind.Home, id: 'h2' },
      { kind: SyncScopeKind.ShoppingList, id: 'list-1' },
      { kind: SyncScopeKind.ShoppingList, id: 'list-2' },
      { kind: SyncScopeKind.ShoppingList, id: 'list-3' },
    ];
    const server = await openSwitcher(
      answering => {
        answerScope(answering, HOLIDAY);
        answerReach(answering, reached);
        return answering.answers(AcceptShoppingListInviteDocument, {
          acceptShoppingListInvite: {
            __typename: 'AcceptShoppingListInvitePayload',
            shoppingList: { id: 'list-9' },
          },
        });
      },
      [HOLIDAY_INVITE],
    );
    await reachRead(server);

    answerReach(server, [
      ...reached,
      { kind: SyncScopeKind.ShoppingList, id: 'list-9' },
    ]);
    fireEvent.press(screen.getByText(t('labels.accept')));
    await server.answered(AcceptShoppingListInviteDocument);
    await reachRead(server, 2);

    expect(useStore.getState().selectedShoppingListId).toBe('list-9');
    expect(row('Holiday')).toBeVisible();
  });
});

describe('deleting from the switcher', () => {
  /** A long-press, held then let go, as a finger does. */
  const longPress = (name: string) => {
    fireEvent(row(name), 'longPress');
    fireEvent.press(row(name));
  };
  const deleteButton = () =>
    screen.getByRole('button', { name: t('labels.delete') });

  it('starts from a long-press on a list one may delete, picked', async () => {
    await openSwitcher();

    longPress('Groceries');

    expect(
      screen.getByText(t('shoppingListSelector.deleteModeTitle', { count: 1 })),
    ).toBeTruthy();
    expect(deleteButton()).toBeEnabled();
  });

  const bin = () => screen.getByTestId(shoppingListTestIDs.deleteListsButton);

  it('starts from the bin with none picked, an archived list among them', async () => {
    const server = await openSwitcher(
      answering =>
        answering.answers(DeleteShoppingListDocument, {
          deleteShoppingList: { __typename: 'DeleteShoppingListPayload' },
        }),
      [],
      [GROCERIES, PICNIC],
    );
    fireEvent.press(
      screen.getByTestId(shoppingListTestIDs.archivedListsToggle),
    );

    fireEvent.press(bin());
    expect(
      screen.getByText(t('shoppingListSelector.chooseLists')),
    ).toBeVisible();
    expect(deleteButton()).toBeDisabled();

    fireEvent.press(row('Picnic'));
    fireEvent.press(deleteButton());
    const toasted = deletionToasted();
    answerAlert(t('labels.delete'));
    await act(() => toasted);

    expect(server.requestsFor(DeleteShoppingListDocument)).toMatchObject([
      { input: { id: 'list-4' } },
    ]);
    expect(toastService.success).toHaveBeenCalledWith(deleted(1));
  });

  it('says why the bin starts nothing where every list is someone else’s', async () => {
    await openSwitcher(undefined, [], [PARTY]);

    fireEvent.press(bin());

    expect(toastService.info).toHaveBeenLastCalledWith(
      t('shoppingListSelector.noneDeletable'),
    );
    expect(screen.getByText(t('shoppingListSelector.title'))).toBeVisible();
  });

  it('never starts on a list one may not delete, which says so', async () => {
    await openSwitcher();

    longPress('Party');
    expect(
      screen.queryByText(
        t('shoppingListSelector.deleteModeTitle', { count: 1 }),
      ),
    ).not.toBeOnTheScreen();

    fireEvent.press(screen.getByTestId(shoppingListTestIDs.listSelectorButton));
    await act(() => Promise.resolve());
    fireEvent.press(screen.getByTestId(shoppingListTestIDs.listSelectorButton));
    longPress('Groceries');
    fireEvent.press(row('Party'));

    expect(
      screen.getByText(t('shoppingListSelector.cannotDeleteShared')),
    ).toBeTruthy();
    expect(
      screen.getByText(t('shoppingListSelector.deleteModeTitle', { count: 1 })),
    ).toBeTruthy();
  });

  it('switches nothing while picking, and offers no delete with none picked', async () => {
    await openSwitcher();

    longPress('Groceries');
    fireEvent.press(row('Groceries'));
    fireEvent.press(row('Camping'));

    expect(useStore.getState().selectedShoppingListId).toBe('list-1');
    expect(
      screen.getByText(t('shoppingListSelector.deleteModeTitle', { count: 1 })),
    ).toBeTruthy();
    fireEvent.press(row('Camping'));
    expect(deleteButton()).toBeDisabled();
  });

  /** Resolves once the delete has toasted what it deleted: its last step. */
  const deletionToasted = () =>
    withDeadline(
      done => {
        jest.mocked(toastService.success).mockImplementationOnce(() => {
          done();
        });
        return () => undefined;
      },
      () => 'the delete never toasted what it deleted',
    );

  /**
   * Resolves once the delete has toasted (`success` what went, `error` a
   * refusal) and the List is on `id`. It moves off a deleted list a render
   * after the removal shows, which may come after the toast.
   */
  const toastedOn = (kind: 'success' | 'error', id: string) =>
    withDeadline(
      done => {
        let toasted = false;
        const check = () => {
          if (toasted && useStore.getState().selectedShoppingListId === id) {
            done();
          }
        };
        jest.mocked(toastService[kind]).mockImplementationOnce(() => {
          toasted = true;
          check();
        });
        return useStore.subscribe(check);
      },
      () => `the delete never toasted ${kind} with the List on ${id}`,
    );

  it('deletes one list once confirmed, naming it, and moves off it', async () => {
    const server = await openSwitcher(answering =>
      answering.answers(DeleteShoppingListDocument, {
        deleteShoppingList: { __typename: 'DeleteShoppingListPayload' },
      }),
    );

    longPress('Groceries');
    fireEvent.press(deleteButton());
    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('labels.deleteNamed', { name: 'Groceries' }),
      expect.any(String),
      expect.any(Array),
    );
    const toasted = toastedOn('success', 'list-2');
    answerAlert(t('labels.delete'));
    await act(() => toasted);

    expect(server.requestsFor(DeleteShoppingListDocument)[0]).toMatchObject({
      input: { id: 'list-1' },
    });
    expect(useStore.getState().selectedShoppingListId).toBe('list-2');
    expect(toastService.success).toHaveBeenCalledWith(deleted(1));
  });

  it('deletes several in one request, and a list the server refuses comes back with its lines, named', async () => {
    const server = await openSwitcher(answering =>
      answering.answers(BulkDeleteShoppingListsDocument, {
        bulkDeleteShoppingLists: {
          __typename: 'BulkDeleteShoppingListsPayload',
          results: [
            {
              shoppingListId: 'list-1',
              didSucceed: false,
              failure: {
                code: ErrorCode.Forbidden,
                disposition: ErrorDisposition.Fail,
                issues: [],
              },
            },
            { shoppingListId: 'list-3', didSucceed: true, failure: null },
          ],
        },
      }),
    );

    longPress('Groceries');
    fireEvent.press(row('Camping'));
    fireEvent.press(deleteButton());
    const toasted = toastedOn('success', 'list-1');
    answerAlert(t('labels.delete'));
    await act(() => toasted);

    expect(server.requestsFor(BulkDeleteShoppingListsDocument)).toEqual([
      { input: { ids: ['list-1', 'list-3'] } },
    ]);
    expect(server.requestsFor(DeleteShoppingListDocument)).toEqual([]);
    expect(toastService.success).toHaveBeenCalledWith(deleted(1));
    expect(jest.mocked(toastService.error).mock.calls).toEqual([
      [
        expect.stringContaining(
          t('errors.refusedNamed', { names: 'Groceries', why: '' }),
        ),
      ],
    ]);
    expect(screen.getByText('Milk')).toBeOnTheScreen();
    expect(screen.queryByText('Camping')).not.toBeOnTheScreen();
    // Still picked, alone, to try again or leave.
    expect(
      screen.getByText(t('shoppingListSelector.deleteModeTitle', { count: 1 })),
    ).toBeOnTheScreen();
  });

  // The removal shows at once and the List moves off it; the refusal brings
  // both back.
  it('says nothing was deleted when the server refused all of it, and stays on the list', async () => {
    await openSwitcher(server =>
      server.answers(DeleteShoppingListDocument, {
        deleteShoppingList: {
          __typename: 'ForbiddenError',
          code: ErrorCode.Forbidden,
          message: 'No',
        },
      }),
    );

    longPress('Groceries');
    fireEvent.press(deleteButton());
    const refused = toastedOn('error', 'list-1');
    answerAlert(t('labels.delete'));
    await act(() => refused);

    expect(toastService.success).not.toHaveBeenCalled();
    expect(useStore.getState().selectedShoppingListId).toBe('list-1');
    expect(
      screen.getByText(t('shoppingListSelector.deleteModeTitle', { count: 1 })),
    ).toBeOnTheScreen();
  });

  // The app moves to Party by itself as Groceries goes.
  it.each([
    ['another', ['Camping'], 'list-3'],
    ['the one the app had moved to', ['Party'], 'list-2'],
    ['that one again, after another', ['Camping', 'Party'], 'list-2'],
  ])(
    'leaves the person on the list they opened before it was refused: %s',
    async (_which, opened, shown) => {
      const server = await openSwitcher(answering =>
        answering
          .answers(DeleteShoppingListDocument, {
            deleteShoppingList: {
              __typename: 'ForbiddenError',
              code: ErrorCode.Forbidden,
              message: 'No',
            },
          })
          .holds(DeleteShoppingListDocument),
      );
      longPress('Groceries');
      fireEvent.press(deleteButton());
      answerAlert(t('labels.delete'));
      await server.receives(DeleteShoppingListDocument);
      fireEvent.press(screen.getByText(t('labels.cancel')));
      const [first, ...then] = opened;
      fireEvent.press(row(first!));
      for (const name of then) {
        await act(() => Promise.resolve());
        fireEvent.press(
          screen.getByTestId(shoppingListTestIDs.listSelectorButton),
        );
        fireEvent.press(row(name));
      }

      await server.release();

      expect(toastService.error).toHaveBeenCalledTimes(1);
      expect(useStore.getState().selectedShoppingListId).toBe(shown);
    },
  );

  it('hides invitations while picking', async () => {
    await openSwitcher(undefined, [HOLIDAY_INVITE]);
    expect(screen.getByText(t('labels.accept'))).toBeTruthy();

    longPress('Groceries');

    expect(screen.queryByText(t('labels.accept'))).not.toBeOnTheScreen();
  });

  // Fire the sheet's dismissal completion as gorhom would.
  it('is left when the switcher closes', async () => {
    await openSwitcher();
    longPress('Groceries');

    // A pan down is gorhom's to report, as its modal's `dismiss`, which the
    // event reaches from the switcher's title inside it.
    fireEvent(
      screen.getByText(t('shoppingListSelector.deleteModeTitle', { count: 1 })),
      'dismiss',
    );
    fireEvent.press(screen.getByTestId(shoppingListTestIDs.listSelectorButton));

    expect(screen.getByText(t('shoppingListSelector.title'))).toBeTruthy();
  });

  it('is left on Cancel', async () => {
    await openSwitcher();

    longPress('Groceries');
    fireEvent.press(screen.getByText(t('labels.cancel')));

    expect(screen.getByText(t('shoppingListSelector.title'))).toBeTruthy();
  });
});
