import { act, fireEvent, screen } from '@testing-library/react-native';
import type { DocumentNode } from 'graphql';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderScreenOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { reachRead, reachReads } from '#/test-utils/builders/feed';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aHome } from '#/test-utils/builders/home';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import {
  aListLine,
  aShoppingList,
  type ShoppingListLineSeed,
  type ShoppingListSeed,
} from '#/test-utils/builders/shoppingList';
import { useStore } from '#store';
import { translateIn, type TranslationKey } from '#i18n';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { counted } from '#/test-utils/countedEvents';
import { settledInAct } from '#/test-utils/settledInAct';
import { lightTheme } from '#theme/themes';
import { kitTestIDs } from '#components/testIDs';
import {
  CollaboratorRole,
  ListStatus,
  MembershipRole,
  Priority,
  RecurringPattern,
} from '#graphql/generated/schemaTypes';
import {
  AddItemToShoppingListDocument,
  BulkRemoveItemsFromShoppingListDocument,
  CancelShoppingListRecurrenceDocument,
  CompleteShoppingListDocument,
  UpdateShoppingListRecurrenceDocument,
  CreateShoppingListDocument,
  DeleteShoppingListDocument,
  DeleteShoppingListReminderDocument,
  MarkShoppingListAsTemplateDocument,
  MarkShoppingListAsActiveDocument,
  MarkShoppingListAsDefaultDocument,
  RemoveCollaboratorDocument,
  UpdateShoppingListDocument,
  UpdateShoppingListItemDocument,
  UpdateShoppingListReminderDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { MAX_LIST_NAME_LENGTH } from '#entities/shoppingList/domain/shoppingList';
import { formatMonthDayYear } from '#utils/formatters/date';
import { movedLineId } from '#features/shoppingList/utils/movedLineId';
import { shoppingListDetailScreens } from '../registration';

const t = translateIn('shoppingList');

/** The shopping list tab, which opens the settings. */
const TAB = { name: 'Home', params: { screen: 'ShoppingList' } } as const;
const SHOPPING_TAB = standInText(TAB.name, TAB.params);

/** The settings screen of list `listId`, or of a list to create, over the tab. */
const renderSettings = (
  listId: string | undefined,
  options: NonNullable<Parameters<typeof renderScreenOnDevice>[2]>,
) =>
  renderScreenOnDevice(
    shoppingListDetailScreens.ListSettings,
    {
      name: 'ListSettings',
      params: listId === undefined ? undefined : { listId },
    },
    {
      from: TAB,
      screens: { ShareList: standIn, HomeDetail: standIn },
      ...options,
    },
  );

const USER_ID = 'user-1';
const ME = { id: USER_ID, name: 'Sam' };
const ALEX = { id: 'u2', name: 'Alex' };
const FAMILY = { id: 'h1', name: 'Family' };
const IN_JUNE = '2099-06-10';

/** The person's own list. */
const WEEKLY: ShoppingListSeed = {
  id: 'sl1',
  name: 'Weekly Groceries',
  owner: ME,
};

/** Family, which the person owns. */
const familyHeld = aHome(FAMILY);

/** Family, where the person is a member in `role`. */
const inFamilyAs = (role: MembershipRole) => aHome({ ...FAMILY, role });

const aTemplate = (id: string, name: string) =>
  aShoppingList({ id, name, status: ListStatus.Template, templateName: name });
const STAPLES = aTemplate('tpl1', 'Weekly Staples');
const PARTY = aTemplate('tpl2', 'Party Supplies');

interface Device {
  server?: EdgeServer;
  /** What else the device holds. */
  also?: readonly Seed[];
}

/** An existing list's settings, the device holding `list`. */
function openSettings(
  list: Partial<ShoppingListSeed> = {},
  { server = new EdgeServer(), also = [] }: Device = {},
) {
  renderSettings('sl1', {
    seed: [
      anAccount({ id: USER_ID }),
      ...also,
      aShoppingList({ ...WEEKLY, ...list }),
    ],
    link: server.link,
  });
  return server;
}

/** The create screen. */
function openNewList({ server = new EdgeServer(), also = [] }: Device = {}) {
  renderSettings(undefined, {
    seed: [anAccount({ id: USER_ID }), ...also],
    link: server.link,
  });
  return server;
}

/** A server that takes each create as the offline queue does. */
const creating = () =>
  new EdgeServer().answers(CreateShoppingListDocument, {
    createShoppingList: null,
  });

const opened = () => useStore.getState().selectedShoppingListId;

/** Presses `label` on the last alert raised, as the person answers it. */
function answerAlert(label: string) {
  const [, , buttons] = jest.mocked(alertService.alert).mock.calls.at(-1) ?? [];
  const button = buttons?.find(candidate => candidate.text === label);
  if (!button?.onPress) throw new Error(`no ${label} on the last alert`);
  button.onPress();
}

/** Presses Undo on the last thing the app said it did. */
function pressUndo() {
  const [, options] = jest.mocked(toastService.success).mock.calls.at(-1) ?? [];
  if (options?.action?.label !== t('labels.undo')) {
    throw new Error('the last toast offers no Undo');
  }
  options.action.onPress();
}

const save = () => screen.getByText(t('labels.save'));

/** The bar's Save reads in the accent only with something to save. */
const SAVE_UNCHANGED = { color: lightTheme.colors.textPrimary };
const SAVE_CHANGED = { color: lightTheme.colors.primaryText };

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({ selectedShoppingListId: 'sl1' });
});

afterEach(() => {
  useStore.setState({ apiReachable: true });
});

describe('an owner’s list', () => {
  it('is filled in as it stands, with nothing to save until it changes', () => {
    openSettings({ isDefault: true });

    expect(screen.getByDisplayValue('Weekly Groceries')).toBeVisible();
    expect(
      screen.getByLabelText(t('shoppingListScreens.defaultList')).props.value,
    ).toBe(true);
    expect(save()).toHaveStyle(SAVE_UNCHANGED);
    // A list moves home from the home's screen, never here.
    expect(
      screen.queryByText(t('shoppingListScreens.linkToHome')),
    ).not.toBeOnTheScreen();

    fireEvent(
      screen.getByLabelText(t('shoppingListScreens.defaultList')),
      'valueChange',
      false,
    );
    expect(save()).toHaveStyle(SAVE_CHANGED);
  });

  it('caps the name at the length the server accepts', () => {
    openSettings();

    expect(screen.getByDisplayValue('Weekly Groceries').props.maxLength).toBe(
      MAX_LIST_NAME_LENGTH,
    );
  });

  it('saves a rename, trimmed', async () => {
    const server = openSettings();

    fireEvent.changeText(
      screen.getByDisplayValue('Weekly Groceries'),
      '  Pantry run ',
    );
    fireEvent.press(save());
    await server.receives(UpdateShoppingListDocument);

    expect(server.requestsFor(UpdateShoppingListDocument)).toMatchObject([
      { input: { name: 'Pantry run' } },
    ]);
  });

  it('refuses an empty name on the field, writing nothing', async () => {
    const server = openSettings();

    fireEvent.changeText(screen.getByDisplayValue('Weekly Groceries'), '  ');
    await settledInAct(() => fireEvent.press(save()));

    expect(screen.getByText(t('errors.listNameEmpty'))).toBeTruthy();
    expect(toastService.error).not.toHaveBeenCalled();
    expect(server.requestsFor(UpdateShoppingListDocument)).toEqual([]);
  });

  it('becomes the default through the write that unsets the old one', async () => {
    const server = openSettings({}, { server: takingStatuses() });

    fireEvent(
      screen.getByLabelText(t('shoppingListScreens.defaultList')),
      'valueChange',
      true,
    );
    fireEvent.press(save());
    await server.receives(MarkShoppingListAsDefaultDocument);

    expect(server.requestsFor(MarkShoppingListAsDefaultDocument)).toMatchObject(
      [{ input: { id: 'sl1' } }],
    );
    await settledInAct(() => undefined);
    expect(server.requestsFor(UpdateShoppingListDocument)).toEqual([]);
  });

  it('stops being the default with the save', async () => {
    const server = openSettings({ isDefault: true });

    fireEvent(
      screen.getByLabelText(t('shoppingListScreens.defaultList')),
      'valueChange',
      false,
    );
    fireEvent.press(save());
    await server.receives(UpdateShoppingListDocument);

    const [sent] = server.requestsFor(UpdateShoppingListDocument);
    expect(sent).toMatchObject({ input: { isDefault: false } });
    // A name left as it was says nothing against one given elsewhere.
    expect(sent).not.toHaveProperty('input.name');
  });

  it('cannot be saved twice while a save is going', async () => {
    const server = openSettings();

    fireEvent.changeText(screen.getByDisplayValue('Weekly Groceries'), 'Shop');
    // The form validates before the save starts; the press settles both.
    await settledInAct(() => fireEvent.press(save()));
    await server.receives(UpdateShoppingListDocument);

    expect(
      screen.getByRole('button', { name: t('labels.saving') }),
    ).toBeDisabled();
  });

  it('heads each group of settings, for a reader who moves by headings', () => {
    openSettings();

    for (const heading of [
      t('labels.general'),
      t('shoppingListScreens.listStatusSection'),
      t('shoppingListScreens.recurringSection'),
      t('shoppingListScreens.templateSection'),
      t('shoppingListScreens.reminderSection'),
      t('shoppingListScreens.sharing'),
      t('labels.dangerZone'),
    ]) {
      expect(screen.getByRole('header', { name: heading })).toBeTruthy();
    }
  });

  it('manages its members', () => {
    openSettings();

    fireEvent.press(screen.getByText(t('shoppingListScreens.manageMembers')));

    expect(
      screen.getByText(standInText('ShareList', { listId: 'sl1' })),
    ).toBeVisible();
  });

  it.each([
    [[{ personId: 'u3' }], 'This list is shared with 1 member'],
    [
      [{ personId: 'u3' }, { personId: 'u4' }],
      'This list is shared with 2 members',
    ],
  ])('says how many it is shared with', (collaborators, said) => {
    openSettings({ collaborators });

    expect(screen.getByText(said)).toBeVisible();
  });

  it('offers no way to leave its own list', () => {
    openSettings();

    expect(screen.queryByText(t('labels.leaveList'))).not.toBeOnTheScreen();
  });

  it.each<[string, () => EdgeServer]>([
    [
      'once confirmed',
      () =>
        new EdgeServer().answers(DeleteShoppingListDocument, {
          deleteShoppingList: { __typename: 'DeleteShoppingListPayload' },
        }),
    ],
    // The offline queue resolves a write it takes with no payload.
    [
      'offline, the delete queued',
      () =>
        new EdgeServer().answers(DeleteShoppingListDocument, {
          deleteShoppingList: null,
        }),
    ],
  ])('is deleted %s, and the screen goes back', async (_label, answering) => {
    const server = openSettings({}, { server: answering() });

    fireEvent.press(screen.getByText(t('labels.deleteList')));
    answerAlert(t('labels.delete'));
    await server.answered(DeleteShoppingListDocument);

    expect(server.requestsFor(DeleteShoppingListDocument)).toMatchObject([
      { input: { id: 'sl1' } },
    ]);
    expect(opened()).toBeNull();
    expect(screen.getByText(SHOPPING_TAB)).toBeVisible();
    expect(screen.queryByText(t('labels.deleteList'))).toBeNull();
    expect(toastService.success).toHaveBeenLastCalledWith(
      t('shoppingListSelector.deletedToast', { count: 1 }),
    );
  });

  it('stays when the delete is refused', async () => {
    const server = openSettings(
      {},
      {
        server: new EdgeServer().answers(DeleteShoppingListDocument, {
          deleteShoppingList: {
            __typename: 'ForbiddenError',
            code: 'FORBIDDEN',
            message: 'Not yours',
          },
        }),
      },
    );

    fireEvent.press(screen.getByText(t('labels.deleteList')));
    answerAlert(t('labels.delete'));
    await server.answered(DeleteShoppingListDocument);

    expect(opened()).toBe('sl1');
    expect(screen.getByText(t('labels.deleteList'))).toBeVisible();
    expect(screen.queryByText(SHOPPING_TAB)).toBeNull();
  });
});

type OnePress = [
  string,
  Partial<ShoppingListSeed>,
  TranslationKey<'shoppingList'>,
  DocumentNode,
];

/** Refused as the server refuses one who may not. */
const FORBIDDEN = {
  __typename: 'ForbiddenError',
  code: 'FORBIDDEN',
  message: 'Not yours',
} as const;

/** What takes a list out of the lists to shop from, and what brings it back. */
interface TakenOut {
  control: TranslationKey<'shoppingList'>;
  said: string;
  sent: DocumentNode;
  input: object;
  back: DocumentNode;
  backInput: object;
  refuses: (server: EdgeServer) => EdgeServer;
}

const NAMED = { name: 'Weekly Groceries' };
const TAKEN_OUT: readonly [string, TakenOut][] = [
  [
    'completed',
    {
      control: 'shoppingListScreens.markComplete',
      said: t('shoppingListScreens.completedToast', NAMED),
      sent: CompleteShoppingListDocument,
      input: { id: 'sl1' },
      back: MarkShoppingListAsActiveDocument,
      backInput: { id: 'sl1' },
      refuses: server =>
        server.answers(CompleteShoppingListDocument, {
          completeShoppingList: FORBIDDEN,
        }),
    },
  ],
  [
    'archived',
    {
      control: 'labels.archiveList',
      said: t('shoppingListScreens.archivedToast', NAMED),
      sent: UpdateShoppingListDocument,
      input: { id: 'sl1', status: ListStatus.Archived },
      back: UpdateShoppingListDocument,
      backInput: { id: 'sl1', status: ListStatus.Active },
      refuses: server =>
        server.answers(UpdateShoppingListDocument, {
          updateShoppingList: FORBIDDEN,
        }),
    },
  ],
  [
    'kept as a template',
    {
      control: 'labels.saveAsTemplate',
      said: t('shoppingListScreens.templateToast', NAMED),
      sent: MarkShoppingListAsTemplateDocument,
      input: { id: 'sl1', templateName: 'Weekly Groceries' },
      back: UpdateShoppingListDocument,
      backInput: { id: 'sl1', status: ListStatus.Active },
      refuses: server =>
        server.answers(MarkShoppingListAsTemplateDocument, {
          markShoppingListAsTemplate: FORBIDDEN,
        }),
    },
  ],
];

/** A server that takes every change to a list's status, as the queue does. */
const takingStatuses = () =>
  new EdgeServer()
    .answers(CompleteShoppingListDocument, { completeShoppingList: null })
    .answers(MarkShoppingListAsActiveDocument, {
      markShoppingListAsActive: null,
    })
    .answers(UpdateShoppingListDocument, { updateShoppingList: null })
    .answers(MarkShoppingListAsTemplateDocument, {
      markShoppingListAsTemplate: null,
    })
    .answers(MarkShoppingListAsDefaultDocument, {
      markShoppingListAsDefault: null,
    });

describe('its status, repeats, reminder and template', () => {
  it.each(TAKEN_OUT)(
    'goes back to the lists once %s, says so, and is brought back by Undo',
    async (_label, { control, said, sent, input, back, backInput }) => {
      const server = openSettings({}, { server: takingStatuses() });

      fireEvent.press(screen.getByText(t(control)));
      await server.answered(sent);

      expect(server.requestsFor(sent)).toMatchObject([{ input }]);
      expect(opened()).toBeNull();
      expect(screen.getByText(SHOPPING_TAB)).toBeVisible();
      expect(toastService.success).toHaveBeenLastCalledWith(
        said,
        expect.anything(),
      );

      await settledInAct(pressUndo);
      await server.answered(back, back === sent ? 2 : 1);

      expect(server.requestsFor(back).at(-1)).toMatchObject({
        input: backInput,
      });
      expect(opened()).toBe('sl1');
      expect(toastService.success).toHaveBeenLastCalledWith(
        t('shoppingListScreens.restoredToast', NAMED),
      );
      expect(server.requestsFor(MarkShoppingListAsDefaultDocument)).toEqual([]);
    },
  );

  // The server passes the mark to another list as this one leaves.
  it.each(TAKEN_OUT)(
    'is the default again, for its owner, when Undo brings it back once %s',
    async (_label, { control, back }) => {
      const server = openSettings(
        { isDefault: true },
        { server: takingStatuses() },
      );

      fireEvent.press(screen.getByText(t(control)));
      await settledInAct(() => undefined);
      await settledInAct(pressUndo);
      await server.answered(MarkShoppingListAsDefaultDocument);

      expect(server.requestsFor(back)).not.toEqual([]);
      expect(
        server.requestsFor(MarkShoppingListAsDefaultDocument),
      ).toMatchObject([{ input: { id: 'sl1' } }]);
    },
  );

  it('leaves the default to its owner when an editor takes it back', async () => {
    const server = openSettings(
      {
        isDefault: true,
        owner: ALEX,
        collaborators: [
          { personId: USER_ID, role: CollaboratorRole.Editor, canEdit: true },
        ],
      },
      { server: takingStatuses() },
    );

    fireEvent.press(screen.getByText(t('shoppingListScreens.markComplete')));
    await settledInAct(() => undefined);
    await settledInAct(pressUndo);
    await server.answered(MarkShoppingListAsActiveDocument);

    expect(opened()).toBe('sl1');
    expect(server.requestsFor(MarkShoppingListAsDefaultDocument)).toEqual([]);
  });

  const COMPLETED_ON = '2026-12-20T12:00:00.000Z';
  it.each<
    [
      string,
      Partial<ShoppingListSeed>,
      {
        control: TranslationKey<'shoppingList'>;
        back: DocumentNode;
        backInput: object;
        said: string;
        shown: string | null;
      },
    ]
  >([
    [
      'a completed list kept as a template, completed when it was with what it cost',
      {
        status: ListStatus.Completed,
        completedAt: COMPLETED_ON,
        totalCost: { amount: 42.5, currencyCode: 'USD' },
      },
      {
        control: 'labels.saveAsTemplate',
        back: CompleteShoppingListDocument,
        backInput: {
          id: 'sl1',
          completedAt: COMPLETED_ON,
          totalPrice: { amount: '42.5', currencyCode: 'USD' },
        },
        said: t('shoppingListScreens.backInArchiveToast', NAMED),
        shown: 'sl1',
      },
    ],
    [
      'an archived list kept as a template, archived',
      { status: ListStatus.Archived },
      {
        control: 'labels.saveAsTemplate',
        back: UpdateShoppingListDocument,
        backInput: { id: 'sl1', status: ListStatus.Archived },
        said: t('shoppingListScreens.backInArchiveToast', NAMED),
        shown: 'sl1',
      },
    ],
    [
      'a paused list completed, paused',
      { status: ListStatus.Paused },
      {
        control: 'shoppingListScreens.markComplete',
        back: UpdateShoppingListDocument,
        backInput: { id: 'sl1', status: ListStatus.Paused },
        said: t('shoppingListScreens.restoredToast', NAMED),
        shown: 'sl1',
      },
    ],
    // No list to shop from, so the app shows another.
    [
      'a template archived, by its own name',
      { status: ListStatus.Template, templateName: 'Staples' },
      {
        control: 'labels.archiveList',
        back: MarkShoppingListAsTemplateDocument,
        backInput: { id: 'sl1', templateName: 'Staples' },
        said: t('shoppingListScreens.templateToast', { name: 'Staples' }),
        shown: null,
      },
    ],
  ])(
    'is put back as it was by Undo: %s',
    async (_label, list, { control, back, backInput, said, shown }) => {
      const server = openSettings(list, { server: takingStatuses() });

      fireEvent.press(screen.getByText(t(control)));
      await settledInAct(() => undefined);
      await settledInAct(pressUndo);
      await server.answered(back, server.requestsFor(back).length > 1 ? 2 : 1);

      expect(server.requestsFor(back).at(-1)).toMatchObject({
        input: backInput,
      });
      expect(opened()).toBe(shown);
      expect(toastService.success).toHaveBeenLastCalledWith(said);
    },
  );

  it('stays off the screen when refused after the person opened another list', async () => {
    const server = openSettings(
      {},
      {
        server: new EdgeServer()
          .answers(CompleteShoppingListDocument, {
            completeShoppingList: FORBIDDEN,
          })
          .holds(CompleteShoppingListDocument),
        also: [
          aShoppingList({ id: 'sl2', name: 'Party', isDefault: true }),
          aShoppingList({ id: 'sl3', name: 'Camping' }),
        ],
      },
    );
    fireEvent.press(screen.getByText(t('shoppingListScreens.markComplete')));
    await server.receives(CompleteShoppingListDocument);
    act(() => {
      useStore.setState({ selectedShoppingListId: 'sl3' });
    });

    await server.release();

    expect(opened()).toBe('sl3');
    expect(toastService.error).toHaveBeenCalledTimes(1);
  });

  it.each(TAKEN_OUT)(
    'is the list shown again when it may not be %s, and nothing says it was',
    async (_label, { control, sent, refuses }) => {
      const server = openSettings({}, { server: refuses(new EdgeServer()) });

      fireEvent.press(screen.getByText(t(control)));
      await server.answered(sent);

      expect(opened()).toBe('sl1');
      expect(toastService.error).toHaveBeenCalledTimes(1);
      expect(toastService.success).not.toHaveBeenCalled();
    },
  );

  it('says who it is taken from where others shop from it too', () => {
    openSettings({ collaborators: [{ personId: 'u3' }] });

    expect(
      screen.getByText(t('shoppingListScreens.markCompleteSharedDesc')),
    ).toBeVisible();
    expect(
      screen.getByText(t('shoppingListScreens.archiveListSharedDesc')),
    ).toBeVisible();
  });

  const TWO_LEFT = [
    aListLine({ id: 'eggs', name: 'Eggs', itemId: 'item-eggs' }),
    aListLine({ id: 'milk', name: 'Milk', itemId: 'item-milk' }),
    aListLine({ id: 'bread', name: 'Bread', bought: true }),
  ];
  const ASKS = t('unboughtItems.title', { count: 2 });
  const CAMPING = aShoppingList({
    id: 'sl2',
    name: 'Camping',
    owner: ME,
    lines: [aListLine({ id: 'rope', name: 'Rope' })],
  });

  /** A server that takes what moving items between lists sends, as the queue does. */
  const takingMoves = () =>
    takingStatuses()
      .answers(CreateShoppingListDocument, { createShoppingList: null })
      .answers(DeleteShoppingListDocument, { deleteShoppingList: null })
      .answers(AddItemToShoppingListDocument, { addItemsToShoppingList: null })
      .answers(BulkRemoveItemsFromShoppingListDocument, {
        bulkRemoveItemsFromShoppingList: null,
      });

  it('is marked done with what was not bought left on it, which counts the shop it ends', async () => {
    const server = openSettings(
      { lines: TWO_LEFT },
      { server: takingStatuses() },
    );

    fireEvent.press(screen.getByText(t('shoppingListScreens.markComplete')));
    expect(screen.getByText(ASKS)).toBeVisible();
    expect(server.requestsFor(CompleteShoppingListDocument)).toEqual([]);

    fireEvent.press(screen.getByText(t('unboughtItems.leave', { count: 2 })));
    await server.answered(CompleteShoppingListDocument);

    const [sent] = server.requestsFor(CompleteShoppingListDocument);
    expect(sent).toMatchObject({ input: { id: 'sl1' } });
    expect(sent).not.toHaveProperty('input.moveUnboughtToShoppingListId');
    expect(counted('shop_finished')).toEqual([
      { from: 'list', bought: 1, left: 2 },
    ]);
  });

  it('moves what was not bought to a new list of its name, and Undo takes it back', async () => {
    // Made on this device, which the feed has yet to read back.
    const server = openSettings(
      { lines: TWO_LEFT, isDefault: true, readInFull: false },
      { server: takingMoves() },
    );

    fireEvent.press(screen.getByText(t('shoppingListScreens.markComplete')));
    fireEvent.press(screen.getByText(t('unboughtItems.moveToNew')));
    await server.answered(MarkShoppingListAsDefaultDocument);

    const madeId = opened();
    expect(server.requestsFor(CreateShoppingListDocument)).toMatchObject([
      { input: { id: madeId, name: 'Weekly Groceries' } },
    ]);
    expect(server.requestsFor(CompleteShoppingListDocument)).toMatchObject([
      { input: { id: 'sl1', moveUnboughtToShoppingListId: madeId } },
    ]);
    expect(server.requestsFor(MarkShoppingListAsDefaultDocument)).toMatchObject(
      [{ input: { id: madeId } }],
    );
    expect(toastService.success).toHaveBeenLastCalledWith(
      t('unboughtItems.movedToNew', { count: 2, ...NAMED }),
      expect.anything(),
    );

    await settledInAct(pressUndo);
    await server.answered(MarkShoppingListAsDefaultDocument, 2);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toMatchObject([
      {
        input: {
          shoppingListId: 'sl1',
          items: [
            { item: { itemId: 'item-eggs' } },
            { item: { itemId: 'item-milk' } },
          ],
        },
      },
    ]);
    expect(
      server.requestsFor(BulkRemoveItemsFromShoppingListDocument),
    ).toMatchObject([
      {
        input: {
          ids: ['eggs', 'milk'].map(id => movedLineId(String(madeId), id)),
        },
      },
    ]);
    // Others may have put something on it that this device has yet to see.
    expect(server.requestsFor(DeleteShoppingListDocument)).toEqual([]);
    expect(opened()).toBe('sl1');
    expect(toastService.success).toHaveBeenLastCalledWith(
      [
        t('shoppingListScreens.restoredToast', NAMED),
        t('unboughtItems.newListKept'),
      ].join('. '),
    );
  });

  it('moves what was not bought to a list picked, and Undo takes off only what it put there', async () => {
    const server = openSettings(
      { lines: TWO_LEFT },
      { server: takingMoves(), also: [CAMPING] },
    );

    fireEvent.press(screen.getByText(t('shoppingListScreens.markComplete')));
    fireEvent.press(screen.getByText('Camping'));
    await server.answered(CompleteShoppingListDocument);

    expect(server.requestsFor(CreateShoppingListDocument)).toEqual([]);
    expect(server.requestsFor(CompleteShoppingListDocument)).toMatchObject([
      { input: { id: 'sl1', moveUnboughtToShoppingListId: 'sl2' } },
    ]);
    expect(opened()).toBe('sl2');
    expect(toastService.success).toHaveBeenLastCalledWith(
      t('unboughtItems.movedTo', { count: 2, ...NAMED, target: 'Camping' }),
      expect.anything(),
    );

    await settledInAct(pressUndo);
    await server.answered(BulkRemoveItemsFromShoppingListDocument);

    expect(
      server.requestsFor(BulkRemoveItemsFromShoppingListDocument),
    ).toMatchObject([
      {
        input: {
          ids: [movedLineId('sl2', 'eggs'), movedLineId('sl2', 'milk')],
          versions: ['eggs', 'milk'].map(id => ({
            id: movedLineId('sl2', id),
            version: 1,
          })),
        },
      },
    ]);
    expect(server.requestsFor(DeleteShoppingListDocument)).toEqual([]);
    expect(opened()).toBe('sl1');
  });

  it('puts a line that took an item back as it was with Undo', async () => {
    const server = openSettings(
      { lines: TWO_LEFT },
      {
        server: takingMoves()
          .answers(UpdateShoppingListItemDocument, {
            updateShoppingListItem: null,
          })
          .answers(CompleteShoppingListDocument, {
            completeShoppingList: {
              __typename: 'CompleteShoppingListPayload',
              movedLines: [
                {
                  shoppingListItemId: 'milk',
                  didSucceed: true,
                  landedVersion: 5,
                  lineBeforeMerge: {
                    isPurchased: false,
                    notes: 'Oat',
                    packageSize: { value: 500, unit: { id: 'unit-ml' } },
                    positionKey: 'a7',
                    quantity: { value: 2, unitId: 'unit-pc' },
                    quantityInput: '2',
                    unitPrice: null,
                    upc: null,
                  },
                  // Of another package size than the moved one: it keeps none.
                  shoppingListItem: {
                    id: 'milk2',
                    itemName: 'Milk',
                    item: { id: 'item-milk' },
                    shoppingList: { id: 'sl2' },
                    quantityInput: '3',
                    notes: 'Oat',
                    packageSize: null,
                    positionKey: 'a0',
                    purchaseInfo: { isPurchased: false },
                    version: 5,
                  },
                },
              ],
            },
          }),
        also: [
          aShoppingList({
            id: 'sl2',
            name: 'Camping',
            owner: ME,
            lines: [
              aListLine({
                id: 'milk2',
                version: 4,
                name: 'Milk',
                itemId: 'item-milk',
                quantity: 2,
                unit: 'pc',
                notes: 'Oat',
                packageSize: { weight: 500, unit: 'ml' },
              }),
            ],
          }),
        ],
      },
    );

    fireEvent.press(screen.getByText(t('shoppingListScreens.markComplete')));
    fireEvent.press(screen.getByText('Camping'));
    await server.answered(CompleteShoppingListDocument);
    await settledInAct(pressUndo);
    await server.answered(UpdateShoppingListItemDocument);

    expect(server.requestsFor(UpdateShoppingListItemDocument)).toMatchObject([
      {
        input: {
          id: 'milk2',
          quantity: { value: '2', unit: { id: 'unit-pc' } },
          packageSize: { value: 500, unit: { id: 'unit-ml' } },
          positionKey: 'a7',
          upc: null,
        },
      },
    ]);
  });

  /** Camping, with its beans where it has any. */
  const campingWith = (beans?: Partial<ShoppingListLineSeed>) =>
    aShoppingList({
      id: 'sl2',
      name: 'Camping',
      owner: ME,
      lines: beans && [
        aListLine({
          id: 'beans2',
          name: 'Beans',
          itemId: 'item-beans',
          unit: 'pc',
          ...beans,
        }),
      ],
    });

  /** What the line one pack of beans landed on came to. */
  interface Landed {
    id?: string;
    quantity: number;
    version: number;
    /** What the move left it at, where that is not the version answered. */
    landedVersion?: number | null;
    /** What the list showed of it before, if it did. */
    had?: { quantity: number; isPurchased?: boolean };
  }

  /** The barcode beans on Camping were to be bought as. */
  const UPC = '036000291452';

  /** One pack of beans moved to `camping`, where the server lands it as told. */
  const movesBeans = async (
    camping: Seed,
    { id = 'beans2', quantity, version, landedVersion = version, had }: Landed,
  ) => {
    const server = openSettings(
      {
        lines: [
          aListLine({
            id: 'beans',
            name: 'Beans',
            itemId: 'item-beans',
            quantity: 1,
            unit: 'pc',
          }),
        ],
      },
      {
        server: takingMoves()
          .answers(UpdateShoppingListItemDocument, {
            updateShoppingListItem: null,
          })
          .answers(CompleteShoppingListDocument, {
            completeShoppingList: {
              __typename: 'CompleteShoppingListPayload',
              movedLines: [
                {
                  shoppingListItemId: 'beans',
                  didSucceed: true,
                  landedVersion,
                  lineBeforeMerge: had
                    ? {
                        isPurchased: had.isPurchased ?? false,
                        notes: null,
                        packageSize: null,
                        positionKey: 'a7',
                        quantity: { value: had.quantity, unitId: 'unit-pc' },
                        quantityInput: null,
                        unitPrice: null,
                        upc: UPC,
                      }
                    : null,
                  shoppingListItem: {
                    id,
                    itemName: 'Beans',
                    item: { id: 'item-beans' },
                    shoppingList: { id: 'sl2' },
                    quantity: {
                      value: quantity,
                      unitId: 'unit-pc',
                      unit: { id: 'unit-pc' },
                    },
                    quantityInput: null,
                    notes: null,
                    brand: null,
                    packageSize: null,
                    priceEstimate: { unitPrice: null },
                    purchaseInfo: { isPurchased: false },
                    storeInfo: { preferredStore: null },
                    unitLabel: null,
                    version,
                  },
                },
              ],
            },
          }),
        also: [camping],
      },
    );
    fireEvent.press(screen.getByText(t('shoppingListScreens.markComplete')));
    fireEvent.press(screen.getByText('Camping'));
    await server.answered(CompleteShoppingListDocument);
    return server;
  };

  const MADE = movedLineId('sl2', 'beans');

  it.each<
    [
      string,
      Parameters<typeof campingWith>[0],
      Landed,
      Parameters<typeof campingWith>[0],
      number,
      { positionKey?: string; upc?: string },
    ]
  >([
    [
      'the device had yet to see',
      undefined,
      { quantity: 4, version: 7, had: { quantity: 3 } },
      undefined,
      3,
      { positionKey: 'a7', upc: UPC },
    ],
    [
      'was added to and noted on since',
      { quantity: 3, version: 1 },
      { quantity: 4, version: 2, had: { quantity: 3 } },
      { quantity: 6, notes: 'Red ones', version: 3 },
      5,
      // The device holds no line's barcode, which may be what changed.
      {},
    ],
    [
      'the move made, and was added to since',
      undefined,
      { id: MADE, quantity: 1, version: 1 },
      { id: MADE, quantity: 3, version: 2 },
      2,
      {},
    ],
  ])(
    'takes only what it moved off a line that %s with Undo',
    async (_label, before, landed, since, left, restored) => {
      const server = await movesBeans(campingWith(before), landed);
      if (since) act(() => seedDevice(campingWith(since)));
      await settledInAct(pressUndo);
      await server.answered(UpdateShoppingListItemDocument);

      const [sent, ...more] = server.requestsFor(
        UpdateShoppingListItemDocument,
      );
      expect(more).toEqual([]);
      expect(sent).toEqual({
        input: {
          id: landed.id ?? 'beans2',
          version: since?.version ?? landed.version,
          quantity: { value: left, unit: { id: 'unit-pc' } },
          ...restored,
        },
      });
      expect(
        server.requestsFor(BulkRemoveItemsFromShoppingListDocument),
      ).toEqual([]);
      expect(toastService.success).toHaveBeenLastCalledWith(
        t('shoppingListScreens.restoredToast', NAMED),
      );
    },
  );

  it.each<
    [
      string,
      Parameters<typeof campingWith>[0],
      Landed,
      Parameters<typeof campingWith>[0],
    ]
  >([
    [
      'had been bought there',
      { bought: true, quantity: 9 },
      { quantity: 1, version: 2, had: { quantity: 9, isPurchased: true } },
      undefined,
    ],
    [
      'had been bought there, which the device had yet to see',
      undefined,
      { quantity: 1, version: 7, had: { quantity: 9, isPurchased: true } },
      undefined,
    ],
    [
      'the server kept nothing to undo of',
      undefined,
      { quantity: 1, version: 7, landedVersion: null },
      undefined,
    ],
    [
      'was added to before the answer came',
      undefined,
      { quantity: 6, version: 8, landedVersion: 7, had: { quantity: 3 } },
      undefined,
    ],
    [
      'was noted on since',
      undefined,
      { id: MADE, quantity: 1, version: 1 },
      { id: MADE, quantity: 1, notes: 'Red ones', version: 2 },
    ],
  ])(
    'leaves a line on the other list that %s with Undo, and says so',
    async (_label, before, landed, since) => {
      const server = await movesBeans(campingWith(before), landed);
      if (since) act(() => seedDevice(campingWith(since)));
      await settledInAct(pressUndo);
      await settledInAct(() => undefined);

      expect(server.requestsFor(AddItemToShoppingListDocument)).toHaveLength(1);
      expect(server.requestsFor(UpdateShoppingListItemDocument)).toEqual([]);
      expect(
        server.requestsFor(BulkRemoveItemsFromShoppingListDocument),
      ).toEqual([]);
      expect(opened()).toBe('sl1');
      expect(toastService.success).toHaveBeenLastCalledWith(
        [
          t('shoppingListScreens.restoredToast', NAMED),
          t('unboughtItems.alsoKept', { count: 1, name: 'Camping' }),
        ].join('. '),
      );
    },
  );

  it('takes a line the move brought back off the other list with Undo only as the device last saw it', async () => {
    const server = await movesBeans(campingWith(), { quantity: 1, version: 7 });
    // Saved again since, holding what the move left it with.
    act(() => seedDevice(campingWith({ quantity: 1, version: 8 })));
    server.answers(BulkRemoveItemsFromShoppingListDocument, {
      bulkRemoveItemsFromShoppingList: {
        __typename: 'BulkRemoveItemsFromShoppingListPayload',
        results: [
          {
            shoppingListItemId: 'beans2',
            didSucceed: false,
            failure: { code: 'VERSION_CONFLICT' },
          },
        ],
      },
    });
    await settledInAct(pressUndo);
    await server.answered(BulkRemoveItemsFromShoppingListDocument);
    await settledInAct(() => undefined);

    expect(
      server.requestsFor(BulkRemoveItemsFromShoppingListDocument),
    ).toMatchObject([
      { input: { ids: ['beans2'], versions: [{ id: 'beans2', version: 8 }] } },
    ]);
    // Someone changed it since, which this device has yet to see.
    expect(toastService.success).toHaveBeenLastCalledWith(
      [
        t('shoppingListScreens.restoredToast', NAMED),
        t('unboughtItems.alsoKept', { count: 1, name: 'Camping' }),
      ].join('. '),
    );
  });

  it('keeps on the other list, with Undo, only what could not be brought back', async () => {
    const server = openSettings(
      { lines: TWO_LEFT, isDefault: true },
      {
        server: takingMoves().answers(AddItemToShoppingListDocument, {
          addItemsToShoppingList: {
            __typename: 'AddItemsToShoppingListPayload',
            results: [
              { index: 0, didSucceed: true, item: { id: 'eggs-again' } },
              { index: 1, didSucceed: false, item: null },
            ],
          },
        }),
      },
    );

    fireEvent.press(screen.getByText(t('shoppingListScreens.markComplete')));
    fireEvent.press(screen.getByText(t('unboughtItems.moveToNew')));
    await server.answered(MarkShoppingListAsDefaultDocument);
    const madeId = String(opened());
    await settledInAct(pressUndo);
    await server.answered(MarkShoppingListAsDefaultDocument, 2);

    expect(server.requestsFor(DeleteShoppingListDocument)).toEqual([]);
    expect(
      server.requestsFor(BulkRemoveItemsFromShoppingListDocument),
    ).toMatchObject([{ input: { ids: [movedLineId(madeId, 'eggs')] } }]);
    expect(opened()).toBe('sl1');
    expect(toastService.error).toHaveBeenCalledWith(
      t('unboughtItems.notBroughtBack', { count: 1, ...NAMED }),
    );
    expect(toastService.success).not.toHaveBeenCalledWith(
      t('shoppingListScreens.restoredToast', NAMED),
    );
  });

  it('leaves on the new list, with Undo, what was added to it or bought since', async () => {
    const madeLine = (listId: string, id: string, itemName: string) => ({
      shoppingListItemId: id,
      didSucceed: true,
      landedVersion: 1,
      lineBeforeMerge: null,
      shoppingListItem: {
        id: movedLineId(listId, id),
        itemName,
        item: { id: `item-${id}` },
        shoppingList: { id: listId },
        purchaseInfo: { isPurchased: false },
        priority: Priority.Low,
        // As a line says that names none of them.
        brand: null,
        notes: null,
        packageSize: null,
        priceEstimate: { unitPrice: null },
        quantity: null,
        storeInfo: { preferredStore: null },
        unitLabel: null,
        version: 1,
      },
    });
    const server = openSettings(
      { lines: TWO_LEFT },
      {
        server: takingMoves().answersFrom(
          CompleteShoppingListDocument,
          ({ input: { moveUnboughtToShoppingListId: to } }) => ({
            completeShoppingList: {
              __typename: 'CompleteShoppingListPayload',
              movedLines: [
                madeLine(String(to), 'eggs', 'Eggs'),
                madeLine(String(to), 'milk', 'Milk'),
              ],
            },
          }),
        ),
      },
    );

    fireEvent.press(screen.getByText(t('shoppingListScreens.markComplete')));
    fireEvent.press(screen.getByText(t('unboughtItems.moveToNew')));
    await server.answered(CompleteShoppingListDocument);
    const madeId = String(opened());
    act(() => {
      seedDevice(
        aShoppingList({
          id: madeId,
          owner: ME,
          lines: [
            aListLine({
              id: movedLineId(madeId, 'eggs'),
              name: 'Eggs',
              itemId: 'item-eggs',
              bought: true,
              version: 2,
            }),
            aListLine({
              id: movedLineId(madeId, 'milk'),
              name: 'Milk',
              itemId: 'item-milk',
              priority: Priority.Low,
            }),
            aListLine({ id: 'rope', name: 'Rope' }),
          ],
        }),
      );
    });
    await settledInAct(pressUndo);
    await server.answered(BulkRemoveItemsFromShoppingListDocument);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toMatchObject([
      { input: { items: [{ item: { itemId: 'item-milk' } }] } },
    ]);
    expect(
      server.requestsFor(BulkRemoveItemsFromShoppingListDocument),
    ).toMatchObject([{ input: { ids: [movedLineId(madeId, 'milk')] } }]);
    expect(server.requestsFor(DeleteShoppingListDocument)).toEqual([]);
  });

  it('says only what failed when the other list keeps the items with Undo', async () => {
    const server = openSettings(
      { lines: TWO_LEFT },
      {
        server: takingMoves().answers(BulkRemoveItemsFromShoppingListDocument, {
          bulkRemoveItemsFromShoppingList: FORBIDDEN,
        }),
        also: [CAMPING],
      },
    );

    fireEvent.press(screen.getByText(t('shoppingListScreens.markComplete')));
    fireEvent.press(screen.getByText('Camping'));
    await server.answered(CompleteShoppingListDocument);
    await settledInAct(pressUndo);
    await server.answered(BulkRemoveItemsFromShoppingListDocument);
    await settledInAct(() => undefined);

    expect(opened()).toBe('sl1');
    expect(toastService.success).not.toHaveBeenCalledWith(
      t('shoppingListScreens.restoredToast', NAMED),
    );
  });

  it('offers no Undo where the list picked had bought one of them, until the server says what became of it', async () => {
    const server = openSettings(
      { lines: TWO_LEFT },
      {
        server: takingMoves(),
        also: [
          aShoppingList({
            id: 'sl2',
            name: 'Camping',
            owner: ME,
            lines: [
              aListLine({
                id: 'milk2',
                name: 'Milk',
                itemId: 'item-milk',
                bought: true,
              }),
            ],
          }),
        ],
      },
    );

    fireEvent.press(screen.getByText(t('shoppingListScreens.markComplete')));
    fireEvent.press(screen.getByText('Camping'));
    await server.answered(CompleteShoppingListDocument);

    expect(toastService.success).toHaveBeenLastCalledWith(
      t('unboughtItems.movedTo', { count: 2, ...NAMED, target: 'Camping' }),
    );
  });

  it('is the list shown again when the new list is refused', async () => {
    const server = openSettings(
      { lines: TWO_LEFT },
      {
        server: takingMoves().answers(CreateShoppingListDocument, {
          createShoppingList: FORBIDDEN,
        }),
      },
    );

    fireEvent.press(screen.getByText(t('shoppingListScreens.markComplete')));
    fireEvent.press(screen.getByText(t('unboughtItems.moveToNew')));
    await server.answered(CreateShoppingListDocument);
    await settledInAct(() => undefined);

    expect(opened()).toBe('sl1');
    expect(toastService.error).toHaveBeenCalledTimes(1);
    expect(toastService.success).not.toHaveBeenCalled();
  });

  it('is the list shown again when the move is refused, and the new list stays', async () => {
    const server = openSettings(
      { lines: TWO_LEFT },
      {
        server: takingMoves().answers(CompleteShoppingListDocument, {
          completeShoppingList: FORBIDDEN,
        }),
      },
    );

    fireEvent.press(screen.getByText(t('shoppingListScreens.markComplete')));
    fireEvent.press(screen.getByText(t('unboughtItems.moveToNew')));
    const madeId = opened();
    await server.answered(CompleteShoppingListDocument);
    await settledInAct(() => undefined);

    expect(server.requestsFor(CreateShoppingListDocument)).toMatchObject([
      { input: { id: madeId } },
    ]);
    expect(server.requestsFor(DeleteShoppingListDocument)).toEqual([]);
    expect(opened()).toBe('sl1');
    expect(toastService.error).toHaveBeenCalledTimes(1);
    expect(toastService.info).toHaveBeenCalledWith(
      t('unboughtItems.newListKept'),
    );
    expect(toastService.success).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<ShoppingListSeed>]>([
    [
      'everything was bought',
      { lines: [aListLine({ id: 'milk', bought: true })] },
    ],
    [
      'the person may not take items off it',
      {
        lines: TWO_LEFT,
        owner: ALEX,
        collaborators: [
          { personId: USER_ID, role: CollaboratorRole.Editor, canEdit: true },
        ],
      },
    ],
    [
      'it is a template',
      { lines: TWO_LEFT, status: ListStatus.Template, templateName: 'Staples' },
    ],
  ])('is completed without a question where %s', async (_label, list) => {
    const server = openSettings(list, { server: takingStatuses() });

    fireEvent.press(screen.getByText(t('shoppingListScreens.markComplete')));
    await server.answered(CompleteShoppingListDocument);

    const [sent] = server.requestsFor(CompleteShoppingListDocument);
    expect(sent).toMatchObject({ input: { id: 'sl1' } });
    expect(sent).not.toHaveProperty('input.moveUnboughtToShoppingListId');
  });

  it.each<OnePress>([
    [
      'stops repeating',
      { repeats: { pattern: RecurringPattern.Weekly } },
      'shoppingListScreens.stopRecurring',
      CancelShoppingListRecurrenceDocument,
    ],
    [
      'clears its reminder',
      { remindsOn: IN_JUNE },
      'shoppingListScreens.clearReminder',
      DeleteShoppingListReminderDocument,
    ],
  ])('%s at a press', async (_label, list, control, document) => {
    const server = openSettings(list);

    fireEvent.press(screen.getByText(t(control)));
    await server.receives(document);

    expect(server.requestsFor(document)).toMatchObject([
      { input: { id: 'sl1' } },
    ]);
  });

  it('offers a reminder only with an account, which the server sends it to', () => {
    openSettings();
    expect(
      screen.getByText(t('shoppingListScreens.reminderSection')),
    ).toBeVisible();

    act(() => seedDevice(aDeviceProfile({ id: USER_ID })));

    expect(
      screen.queryByText(t('shoppingListScreens.reminderSection')),
    ).toBeNull();
    expect(screen.getByText(t('labels.archiveList'))).toBeVisible();
  });

  it.each([
    [ListStatus.Completed, MarkShoppingListAsActiveDocument, { id: 'sl1' }],
    [
      ListStatus.Archived,
      UpdateShoppingListDocument,
      { id: 'sl1', status: ListStatus.Active },
    ],
  ])('is restored once %s, staying open', async (status, document, input) => {
    const server = openSettings({ status }, { server: takingStatuses() });

    fireEvent.press(screen.getByText(t('shoppingListScreens.restoreList')));
    await server.answered(document);

    expect(server.requestsFor(document)).toMatchObject([{ input }]);
    expect(screen.getByText(t('labels.archiveList'))).toBeVisible();
    expect(toastService.success).toHaveBeenLastCalledWith(
      t('shoppingListScreens.restoredToast', NAMED),
    );
  });

  it('repeats on the pattern picked, every time', async () => {
    const server = openSettings();

    fireEvent.press(screen.getByText(t('shoppingListScreens.makeRecurring')));
    fireEvent.press(screen.getByText(t('shoppingListScreens.patternWeekly')));
    await server.receives(UpdateShoppingListRecurrenceDocument);

    expect(
      server.requestsFor(UpdateShoppingListRecurrenceDocument),
    ).toMatchObject([
      {
        input: {
          id: 'sl1',
          recurringPattern: RecurringPattern.Weekly,
          recurringInterval: 1,
        },
      },
    ]);
  });

  // The reminder already set opens the calendar on its month.
  it('reminds on the day picked', async () => {
    const server = openSettings({ remindsOn: IN_JUNE });

    fireEvent.press(
      screen.getByText(formatMonthDayYear(new Date(2099, 5, 10))),
    );
    fireEvent.press(screen.getByText('20'));
    await server.receives(UpdateShoppingListReminderDocument);

    expect(
      server.requestsFor(UpdateShoppingListReminderDocument),
    ).toMatchObject([{ input: { reminderOn: '2099-06-20' } }]);
  });
});

describe('a list made from it', () => {
  it('is made from it as a template, and opened', async () => {
    const server = openSettings(
      { status: ListStatus.Template, templateName: 'Weekly' },
      { server: creating() },
    );

    fireEvent.press(
      screen.getByText(t('shoppingListScreens.createFromTemplate')),
    );
    await server.answered(CreateShoppingListDocument);

    expect(server.requestsFor(CreateShoppingListDocument)).toMatchObject([
      { input: { id: opened() } },
    ]);
    expect(screen.getByText(SHOPPING_TAB)).toBeVisible();
    expect(
      screen.queryByText(t('shoppingListScreens.createFromTemplate')),
    ).toBeNull();
  });

  it('is made as its next one, and opened', async () => {
    const server = openSettings(
      {
        repeats: {
          pattern: RecurringPattern.Weekly,
          interval: 1,
          next: IN_JUNE,
        },
      },
      {
        server: creating().answers(UpdateShoppingListRecurrenceDocument, {
          updateShoppingListRecurrence: {
            __typename: 'UpdateShoppingListRecurrencePayload',
          },
        }),
      },
    );

    fireEvent.press(
      screen.getByText(t('shoppingListScreens.generateNextList')),
    );
    await server.answered(UpdateShoppingListRecurrenceDocument);

    expect(server.requestsFor(CreateShoppingListDocument)).toMatchObject([
      { input: { id: opened() } },
    ]);
    expect(screen.getByText(SHOPPING_TAB)).toBeVisible();
    expect(
      screen.queryByText(t('shoppingListScreens.generateNextList')),
    ).toBeNull();
  });
});

describe('a list someone else owns', () => {
  it('shows a viewer its details, read-only', () => {
    openSettings({
      owner: ALEX,
      collaborators: [{ personId: USER_ID }, { personId: 'u3' }],
    });

    expect(screen.queryByText(t('labels.save'))).not.toBeOnTheScreen();
    expect(
      screen.queryByDisplayValue('Weekly Groceries'),
    ).not.toBeOnTheScreen();
    expect(screen.getByText('Weekly Groceries')).toBeTruthy();
    expect(screen.getByText('Alex')).toBeTruthy();
    expect(screen.getByText(t('collaboratorRoles.viewer'))).toBeTruthy();
    expect(
      screen.getByText(t('shoppingListScreens.listStatusActive')),
    ).toBeTruthy();
    expect(
      screen.getByText(t('shoppingListScreens.readOnlyNote')),
    ).toBeTruthy();
    expect(
      screen.getByRole('header', {
        name: t('shoppingListScreens.listInformation'),
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(t('labels.memberCount', { count: 2 })),
    ).toBeTruthy();
    expect(
      screen.queryByText(t('shoppingListScreens.manageMembers')),
    ).not.toBeOnTheScreen();
  });

  // A home decides who edits its lists; the list's owner cannot share it.
  it("sends a home's guest to its owner or an admin", () => {
    openSettings(
      { home: FAMILY, owner: ALEX },
      { also: [inFamilyAs(MembershipRole.Guest)] },
    );

    expect(
      screen.getByText(t('shoppingListScreens.homeReadOnlyNote')),
    ).toBeTruthy();
    expect(
      screen.queryByText(t('shoppingListScreens.readOnlyNote')),
    ).not.toBeOnTheScreen();
  });

  it('lets a collaborator who may edit change it, but not its default', () => {
    openSettings({
      owner: ALEX,
      collaborators: [
        { personId: USER_ID, role: CollaboratorRole.Editor, canEdit: true },
      ],
    });

    expect(screen.getByDisplayValue('Weekly Groceries')).toBeTruthy();
    expect(save()).toBeTruthy();
    expect(
      screen.queryByLabelText(t('shoppingListScreens.defaultList')),
    ).not.toBeOnTheScreen();
    expect(screen.queryByText(t('labels.deleteList'))).not.toBeOnTheScreen();
  });

  it('lets a collaborator leave once confirmed, and the screen goes back', async () => {
    const server = openSettings(
      { owner: ALEX, collaborators: [{ personId: USER_ID, id: 'share-1' }] },
      {
        server: new EdgeServer().answers(RemoveCollaboratorDocument, {
          removeShoppingListCollaborator: {
            __typename: 'RemoveShoppingListCollaboratorPayload',
          },
        }),
      },
    );

    fireEvent.press(
      screen.getByRole('button', { name: t('labels.leaveList') }),
    );
    answerAlert(t('labels.leaveList'));
    await server.answered(RemoveCollaboratorDocument);

    expect(server.requestsFor(RemoveCollaboratorDocument)).toMatchObject([
      { input: { id: 'share-1' } },
    ]);
    expect(opened()).toBeNull();
    expect(screen.getByText(SHOPPING_TAB)).toBeVisible();
    expect(screen.queryAllByText(t('labels.leaveList'))).toEqual([]);
    expect(toastService.success).toHaveBeenLastCalledWith(
      t('shoppingListScreens.leftToast', NAMED),
    );
  });

  // A row left from before the list joined a home must not dead-end them.
  it('lets a collaborator leave a list since put in a home they are not in', () => {
    openSettings({
      home: FAMILY,
      owner: ALEX,
      collaborators: [{ personId: USER_ID }],
    });

    expect(
      screen.queryByText(t('shoppingListScreens.manageHome')),
    ).not.toBeOnTheScreen();
    expect(
      screen.getByText(t('shoppingListScreens.leaveDescription')),
    ).toBeTruthy();
  });

  it('tells a home member to manage the home rather than leave', () => {
    openSettings(
      { home: FAMILY, owner: ALEX },
      { also: [inFamilyAs(MembershipRole.Member)] },
    );

    const why = t('shoppingListScreens.cantLeaveHomeLinkedMessage', {
      name: 'Family',
    });
    expect(screen.getByText(why)).toBeTruthy();
    expect(
      screen.getByRole('button', { name: `${t('labels.leaveList')}, ${why}` }),
    ).toBeDisabled();
    fireEvent.press(screen.getByText(t('shoppingListScreens.manageHome')));

    expect(
      screen.getByText(standInText('HomeDetail', { homeId: 'h1' })),
    ).toBeVisible();
  });

  it('lets a home member edit it, but delete it only as an admin', () => {
    openSettings(
      { home: FAMILY, owner: ALEX },
      { also: [inFamilyAs(MembershipRole.Member)] },
    );

    expect(screen.getByDisplayValue('Weekly Groceries')).toBeTruthy();
    expect(screen.queryByText(t('labels.deleteList'))).not.toBeOnTheScreen();
  });

  it('lets a home admin delete it', () => {
    openSettings(
      { home: FAMILY, owner: ALEX },
      { also: [inFamilyAs(MembershipRole.Admin)] },
    );

    expect(screen.getByText(t('labels.deleteList'))).toBeTruthy();
  });

  // The account states no email, and a collaborator row missing its email is
  // never taken for the person.
  it('goes back, letting go of the list, once the person no longer reaches it', () => {
    openSettings({
      owner: ALEX,
      collaborators: [{ personId: 'u3', email: null }],
    });

    expect(screen.getByText(SHOPPING_TAB)).toBeVisible();
    expect(screen.queryByText('Weekly Groceries')).toBeNull();
    expect(opened()).toBeNull();
  });
});

describe('while the list is unknown', () => {
  /** Settings for a list the device does not hold; with `feed`, the person's feed runs. */
  const openUnknown = ({ feed = false } = {}) => {
    const server = new EdgeServer();
    renderSettings('sl1', {
      seed: [anAccount({ id: USER_ID })],
      link: server.link,
      feed,
    });
    return server;
  };

  it('waits, rather than show the viewer screen', () => {
    openUnknown();

    expect(screen.getByTestId(kitTestIDs.stateLoading)).toBeVisible();
    expect(screen.queryByText(t('labels.save'))).not.toBeOnTheScreen();
  });

  it('says the list cannot be read offline, and asks nothing on a retry', () => {
    useStore.setState({ apiReachable: false });
    const server = openUnknown({ feed: true });

    expect(screen.getByTestId('state-offline')).toBeTruthy();
    fireEvent.press(screen.getByText(t('labels.tryAgain')));

    expect(reachReads(server)).toEqual([]);
  });

  it('asks the feed again on a retry once the reach leaves the list out', async () => {
    const server = openUnknown({ feed: true });
    await reachRead(server);

    expect(screen.getByTestId('state-error')).toBeTruthy();
    fireEvent.press(screen.getByText(t('labels.tryAgain')));

    await reachRead(server, 2);
    expect(reachReads(server)).toHaveLength(2);
  });
});

describe('a new list', () => {
  it('is created, offering a home and no sharing, leaving or deleting', () => {
    openNewList();

    expect(
      screen.getByRole('button', { name: t('labels.create') }),
    ).toBeVisible();
    expect(
      screen.getByText(t('shoppingListScreens.personalNoHome')),
    ).toBeTruthy();
    expect(
      screen.queryByText(t('shoppingListScreens.manageMembers')),
    ).not.toBeOnTheScreen();
    expect(screen.queryByText(t('labels.leaveList'))).not.toBeOnTheScreen();
    expect(screen.queryByText(t('labels.deleteList'))).not.toBeOnTheScreen();
  });

  it('is made in the home picked, trimmed and default, and opened', async () => {
    const server = openNewList({ server: creating(), also: [familyHeld] });

    fireEvent.press(screen.getByText(t('shoppingListScreens.personalNoHome')));
    fireEvent.press(screen.getByText('Family'));
    fireEvent.changeText(
      screen.getByPlaceholderText(t('shoppingListScreens.listNamePlaceholder')),
      '  Party  ',
    );
    fireEvent(
      screen.getByLabelText(t('shoppingListScreens.defaultList')),
      'valueChange',
      true,
    );
    fireEvent.press(screen.getByText(t('labels.create')));
    await server.answered(CreateShoppingListDocument);

    expect(server.requestsFor(CreateShoppingListDocument)).toMatchObject([
      { input: { id: opened(), name: 'Party', homeId: 'h1', isDefault: true } },
    ]);
    expect(screen.getByText(SHOPPING_TAB)).toBeVisible();
    expect(screen.queryByText(t('labels.create'))).toBeNull();
  });

  it('stays, saying why, when the create is refused', async () => {
    const server = openNewList({
      server: new EdgeServer().answers(CreateShoppingListDocument, {
        createShoppingList: {
          __typename: 'ForbiddenError',
          code: 'FORBIDDEN',
          message: 'Not allowed',
        },
      }),
    });

    fireEvent.changeText(
      screen.getByPlaceholderText(t('shoppingListScreens.listNamePlaceholder')),
      'Party',
    );
    fireEvent.press(screen.getByText(t('labels.create')));
    await server.answered(CreateShoppingListDocument);

    expect(toastService.error).toHaveBeenCalledWith(
      t('errors.codes.forbidden'),
    );
    expect(screen.getByText(t('labels.create'))).toBeVisible();
    expect(screen.queryByText(SHOPPING_TAB)).toBeNull();
  });

  it('names the home picked, and goes back to none', async () => {
    const server = openNewList({ server: creating(), also: [familyHeld] });

    fireEvent.press(screen.getByText(t('shoppingListScreens.personalNoHome')));
    fireEvent.press(screen.getByText('Family'));
    await act(() => Promise.resolve());
    expect(screen.getAllByText('Family')).toHaveLength(1);

    fireEvent.press(screen.getByText('Family'));
    fireEvent.press(screen.getByText(t('shoppingListScreens.personalNoHome')));
    fireEvent.changeText(
      screen.getByPlaceholderText(t('shoppingListScreens.listNamePlaceholder')),
      'Party',
    );
    fireEvent.press(screen.getByText(t('labels.create')));
    await server.answered(CreateShoppingListDocument);

    expect(server.requestsFor(CreateShoppingListDocument)).toEqual([
      {
        input: expect.not.objectContaining({ homeId: expect.anything() }),
      },
    ]);
  });

  it('says the homes cannot be read offline, never that there are none', () => {
    useStore.setState({ apiReachable: false });
    openNewList();

    fireEvent.press(screen.getByText(t('shoppingListScreens.personalNoHome')));

    expect(screen.getByTestId('state-offline')).toBeTruthy();
  });
});

describe('a new list from a saved template', () => {
  it('offers none without saved templates', () => {
    openNewList();

    expect(
      screen.queryByText(t('shoppingListScreens.startFromTemplate')),
    ).not.toBeOnTheScreen();
  });

  it('is never offered on an existing list, which reads no templates', () => {
    openSettings({}, { also: [STAPLES] });

    expect(
      screen.queryByText(t('shoppingListScreens.startFromTemplate')),
    ).not.toBeOnTheScreen();
  });

  it('is named after the template picked, unless a name was typed', async () => {
    openNewList({ also: [STAPLES, PARTY] });
    const name = () =>
      screen.getByPlaceholderText(t('shoppingListScreens.listNamePlaceholder'));

    fireEvent.press(
      screen.getByText(t('shoppingListScreens.noTemplateBlankList')),
    );
    fireEvent.press(screen.getByText('Weekly Staples'));
    await act(() => Promise.resolve());
    expect(name().props.value).toBe('Weekly Staples');

    fireEvent.changeText(name(), 'Saturday');
    fireEvent.press(screen.getByText('Weekly Staples'));
    await act(() => Promise.resolve());
    fireEvent.press(screen.getByText('Party Supplies'));
    expect(name().props.value).toBe('Saturday');
  });

  it('is copied into the home picked, made default, and opened', async () => {
    const server = openNewList({
      server: creating().answers(MarkShoppingListAsDefaultDocument, {
        markShoppingListAsDefault: {
          __typename: 'MarkShoppingListAsDefaultPayload',
        },
      }),
      also: [familyHeld, STAPLES],
    });

    fireEvent.press(
      screen.getByText(t('shoppingListScreens.noTemplateBlankList')),
    );
    fireEvent.press(screen.getByText('Weekly Staples'));
    await act(() => Promise.resolve());
    fireEvent.press(screen.getByText(t('shoppingListScreens.personalNoHome')));
    fireEvent.press(screen.getByText('Family'));
    fireEvent(
      screen.getByLabelText(t('shoppingListScreens.defaultList')),
      'valueChange',
      true,
    );
    fireEvent.press(screen.getByText(t('labels.create')));
    await server.answered(MarkShoppingListAsDefaultDocument);

    expect(server.requestsFor(CreateShoppingListDocument)).toMatchObject([
      { input: { id: opened(), name: 'Weekly Staples', homeId: 'h1' } },
    ]);
    expect(server.requestsFor(MarkShoppingListAsDefaultDocument)).toMatchObject(
      [{ input: { id: opened() } }],
    );
    expect(screen.getByText(SHOPPING_TAB)).toBeVisible();
    expect(screen.queryByText(t('labels.create'))).toBeNull();
  });
});
