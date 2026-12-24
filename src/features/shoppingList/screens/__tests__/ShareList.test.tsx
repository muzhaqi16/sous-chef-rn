import { Share } from 'react-native';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aHome } from '#/test-utils/builders/home';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import {
  EdgeServer,
  renderScreenOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { reachRead, reachReads } from '#/test-utils/builders/feed';
import {
  aShoppingList,
  type ListCollaboratorSeed,
  type ShoppingListSeed,
} from '#/test-utils/builders/shoppingList';
import { useStore } from '#store';
import { translateIn, type TranslationKey } from '#i18n';
import { alertService } from '#services/alertService';
import {
  CollaboratorRole,
  CollaboratorStatus,
  ErrorCode,
  MembershipRole,
} from '#graphql/generated/schemaTypes';
import {
  RemoveCollaboratorDocument,
  UpdateCollaboratorRoleDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { shoppingListDetailScreens } from '../registration';
import { pullToRefresh } from '#/test-utils/pullToRefresh';

const t = translateIn('shoppingList');

/** The list's settings, where sharing is opened from. */
const SETTINGS = { name: 'ListSettings', params: { listId: 'sl1' } } as const;

const ME = 'u1';
const OWNER = 'u2';

/** A list I own, shared by code with Alex, Kim invited, and someone removed. */
const sharedList = (
  overrides: Partial<ShoppingListSeed> = {},
): ShoppingListSeed => ({
  id: 'sl1',
  name: 'Weekly Groceries',
  sharing: { code: 'ABC123', link: 'https://example.com/s/1' },
  owner: { id: ME, name: 'Sam' },
  collaborators: [
    { personId: 'u3', email: 'alex@example.com' },
    {
      personId: 'u4',
      email: 'kim@example.com',
      status: CollaboratorStatus.Pending,
    },
    {
      personId: 'u5',
      email: 'gone@example.com',
      status: CollaboratorStatus.Removed,
    },
  ],
  ...overrides,
});

/** The same list, someone else's, shared with me as `me`. */
const sharedWithMe = (
  me: Omit<ListCollaboratorSeed, 'personId'> = {},
): ShoppingListSeed =>
  sharedList({
    owner: { id: OWNER, name: 'Alex' },
    collaborators: [
      { personId: OWNER, email: 'owner@example.com' },
      { personId: ME, email: `${ME}@example.com`, ...me },
    ],
  });

/**
 * The share screen open on `list`, signed in as me; `also` seeds beside it.
 * With `feed`, my change feed runs against the server.
 */
function openShare(
  list: ShoppingListSeed | null,
  server = new EdgeServer(),
  also: readonly Seed[] = [],
  { feed = false }: { feed?: boolean } = {},
) {
  renderScreenOnDevice(
    shoppingListDetailScreens.ShareList,
    { name: 'ShareList', params: { listId: 'sl1' } },
    {
      from: SETTINGS,
      screens: { HomeDetail: standIn },
      seed: [
        anAccount({ id: ME }),
        ...also,
        ...(list ? [aShoppingList(list)] : []),
      ],
      link: server.link,
      feed,
    },
  );
  return server;
}

/** Presses `label` on the last alert raised, as the person answers it. */
function answerAlert(label: string) {
  const [, , buttons] = jest.mocked(alertService.alert).mock.calls.at(-1) ?? [];
  const button = buttons?.find(candidate => candidate.text === label);
  const { onPress } = button ?? {};
  if (!onPress) throw new Error(`no ${label} on the last alert`);
  act(() => onPress());
}

const roleChip = (role: TranslationKey<'shoppingList'>) =>
  screen.queryByRole('button', { name: t(role) });

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({ isOnline: true, apiReachable: true });
});

describe('reading the list', () => {
  it('says the list cannot be read offline, and asks nothing on a retry', () => {
    useStore.setState({ isOnline: false, apiReachable: false });
    const server = openShare(null, new EdgeServer(), [], { feed: true });

    expect(screen.getByTestId('state-offline')).toBeTruthy();
    fireEvent.press(screen.getByText(t('labels.tryAgain')));

    expect(reachReads(server)).toEqual([]);
  });

  it('asks the feed again on a retry when the list is out of reach', async () => {
    const server = openShare(null, new EdgeServer(), [], { feed: true });
    await reachRead(server);

    expect(screen.getByTestId('state-error')).toBeTruthy();
    fireEvent.press(screen.getByText(t('labels.tryAgain')));

    await reachRead(server, 2);
    expect(reachReads(server)).toHaveLength(2);
  });

  it('asks the feed again on a pull, spinning only while it does', async () => {
    const server = openShare(sharedList(), new EdgeServer(), [], {
      feed: true,
    });
    await reachRead(server);
    const page = () => screen.getByTestId(shoppingListTestIDs.shareListScroll);

    await pullToRefresh(page());

    await reachRead(server, 2);
    expect(reachReads(server)).toHaveLength(2);
    expect(page()).toHaveProp(
      'refreshControl',
      expect.objectContaining({
        props: expect.objectContaining({ refreshing: false }),
      }),
    );
  });
});

describe('without an account', () => {
  it('says sharing needs one, and offers to create it', () => {
    openShare(sharedList());
    act(() => seedDevice(aDeviceProfile({ id: ME })));

    expect(
      screen.getByText(t('shoppingListScreens.sharingNeedsAccount')),
    ).toBeVisible();
    expect(screen.getByText(t('withoutAccount.create'))).toBeVisible();
    expect(
      screen.queryByText(t('shoppingListScreens.shareViaCode')),
    ).toBeNull();
  });
});

describe('the owner', () => {
  it('shares by code and invites in any role', () => {
    openShare(sharedList());

    expect(
      screen.getByText(t('shoppingListScreens.shareViaCode')),
    ).toBeTruthy();
    expect(roleChip('collaboratorRoles.editor')).toBeTruthy();
  });

  it('shares the link the server made for it', () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({
      action: Share.sharedAction,
      activityType: undefined,
    });
    openShare(sharedList());

    fireEvent.press(screen.getByText(t('labels.shareLink')));

    expect(share).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'https://example.com/s/1' }),
    );
  });

  it('sees who it is shared with and who is invited, not who was removed', () => {
    openShare(sharedList());

    expect(screen.getByText('alex@example.com')).toBeTruthy();
    expect(screen.getByText('kim@example.com')).toBeTruthy();
    expect(screen.queryByText('gone@example.com')).not.toBeOnTheScreen();
  });

  it('shows a member whose role this build does not know', () => {
    openShare(
      sharedList({
        collaborators: [
          {
            personId: 'u6',
            email: 'new@example.com',
            role: 'STEWARD' as CollaboratorRole,
          },
        ],
      }),
    );

    expect(screen.getByText('new@example.com')).toBeTruthy();
    expect(screen.getByText(t('labels.unknown'))).toBeTruthy();
  });

  it('removes a member once confirmed', async () => {
    const server = openShare(
      sharedList(),
      new EdgeServer().holds(RemoveCollaboratorDocument),
    );

    const [removeAlex] = screen.getAllByLabelText(
      t('shoppingListScreens.removeMemberA11y'),
    );
    if (!removeAlex) throw new Error('no remove');
    fireEvent.press(removeAlex);
    answerAlert(t('labels.remove'));
    await server.requested(RemoveCollaboratorDocument);

    expect(server.requestsFor(RemoveCollaboratorDocument)[0]).toMatchObject({
      input: { id: 'c-u3' },
    });
  });

  it('changes a member’s role', async () => {
    const server = openShare(
      sharedList(),
      new EdgeServer().answers(UpdateCollaboratorRoleDocument, {
        updateCollaboratorRole: {
          __typename: 'UpdateCollaboratorRolePayload',
        },
      }),
    );

    fireEvent.press(screen.getByText('alex@example.com'));
    expect(screen.getByText(t('collaborators.editPermissions'))).toBeTruthy();
    // The sheet's role cards come after the invite's chips.
    const editor = screen.getAllByText(t('collaboratorRoles.editor')).at(-1);
    if (!editor) throw new Error('no Editor card');
    fireEvent.press(editor);
    fireEvent.press(screen.getByLabelText(t('labels.update')));
    await server.answered(UpdateCollaboratorRoleDocument);

    expect(server.requestsFor(UpdateCollaboratorRoleDocument)[0]).toMatchObject(
      { input: { role: CollaboratorRole.Editor } },
    );
  });

  it('is tagged owner, and never offered a way to leave', () => {
    openShare(
      sharedList({
        collaborators: [{ personId: ME, email: `${ME}@example.com` }],
      }),
    );

    expect(screen.getByText(t('shoppingListScreens.owner'))).toBeTruthy();
    expect(screen.queryByText(t('labels.leaveList'))).not.toBeOnTheScreen();
  });
});

describe('a collaborator', () => {
  it('invites only in roles their own row allows, and manages no one', async () => {
    openShare(
      sharedWithMe({
        role: CollaboratorRole.Contributor,
        canInviteOthers: true,
        canAddItems: true,
        canEditItems: true,
        canMarkPurchased: true,
      }),
    );

    expect(
      screen.queryByText(t('shoppingListScreens.shareViaCode')),
    ).not.toBeOnTheScreen();
    expect(roleChip('collaboratorRoles.contributor')).toBeTruthy();
    expect(roleChip('collaboratorRoles.editor')).not.toBeOnTheScreen();
    expect(
      screen.queryByLabelText(t('shoppingListScreens.removeMemberA11y')),
    ).not.toBeOnTheScreen();
    // A person's press: the card takes none for someone who may not manage.
    await userEvent.setup().press(screen.getByText('owner@example.com'));
    expect(
      screen.queryByText(t('collaborators.editPermissions')),
    ).not.toBeOnTheScreen();
  });

  it('invites no one while their own invitation is pending', () => {
    openShare(
      sharedWithMe({
        status: CollaboratorStatus.Pending,
        canInviteOthers: true,
      }),
    );

    expect(
      screen.queryByLabelText(t('labels.inviteMembers')),
    ).not.toBeOnTheScreen();
  });

  it('leaves once confirmed, by their own row, and goes back', async () => {
    const server = openShare(
      sharedWithMe(),
      new EdgeServer().answers(RemoveCollaboratorDocument, {
        removeShoppingListCollaborator: {
          __typename: 'RemoveShoppingListCollaboratorPayload',
        },
      }),
    );

    fireEvent.press(screen.getByText(t('labels.leaveList')));
    answerAlert(t('labels.leaveList'));
    await server.answered(RemoveCollaboratorDocument);

    expect(server.requestsFor(RemoveCollaboratorDocument)[0]).toMatchObject({
      input: { id: `c-${ME}` },
    });
    expect(
      screen.getByText(standInText(SETTINGS.name, SETTINGS.params)),
    ).toBeVisible();
  });

  it('cannot leave twice while leaving', async () => {
    const server = openShare(
      sharedWithMe(),
      new EdgeServer().holds(RemoveCollaboratorDocument),
    );

    fireEvent.press(screen.getByText(t('labels.leaveList')));
    answerAlert(t('labels.leaveList'));
    await server.requested(RemoveCollaboratorDocument);

    expect(
      screen.getByRole('button', { name: t('labels.leaveList') }),
    ).toBeDisabled();
  });

  it('is told when leaving fails, and stays', async () => {
    const server = openShare(
      sharedWithMe(),
      new EdgeServer().answers(RemoveCollaboratorDocument, {
        removeShoppingListCollaborator: {
          __typename: 'ForbiddenError',
          code: ErrorCode.Forbidden,
          message: 'No',
        },
      }),
    );

    fireEvent.press(screen.getByText(t('labels.leaveList')));
    answerAlert(t('labels.leaveList'));
    await server.answered(RemoveCollaboratorDocument);

    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('labels.error'),
      t('shoppingListScreens.failedToLeave'),
    );
    expect(screen.getByText(t('labels.leaveList'))).toBeVisible();
  });

  // A row with no email is never taken for a person with none on record.
  it('is not mistaken for another member when neither has an email', () => {
    openShare(
      sharedList({
        owner: { id: OWNER, name: 'Alex' },
        collaborators: [{ personId: 'u3', email: null }],
      }),
    );

    expect(screen.queryByText(t('labels.leaveList'))).not.toBeOnTheScreen();
  });
});

describe('a list in a home', () => {
  it('is shared through the home, not here', () => {
    openShare(
      { ...sharedWithMe(), home: { id: 'h1', name: 'Family' } },
      new EdgeServer(),
      [aHome({ id: 'h1', name: 'Family', role: MembershipRole.Member })],
    );

    expect(
      screen.getByText(
        t('shoppingListScreens.shareHomeLinkedNotice', { name: 'Family' }),
      ),
    ).toBeTruthy();
    expect(screen.queryByText(t('labels.leaveList'))).not.toBeOnTheScreen();
    fireEvent.press(screen.getByText(t('shoppingListScreens.manageHome')));

    expect(
      screen.getByText(standInText('HomeDetail', { homeId: 'h1' })),
    ).toBeVisible();
  });
});
