import { Share } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { act, screen, userEvent } from '@testing-library/react-native';
import { useStore } from '#store';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import type { MembershipRole } from '#entities/home/domain/home';
import { ErrorCode, ErrorDisposition } from '#graphql/generated/schemaTypes';
import {
  DeleteHomeDocument,
  DisableHomeJoinLinkDocument,
  EnableHomeJoinLinkDocument,
  LeaveHomeDocument,
  TransferHomeOwnershipDocument,
  UpdateHomeDocument,
  RotateHomeJoinCodeDocument,
  UpdateMembershipDocument,
} from '#operations/home/home.generated';
import { HomeInviteSurfaceDocument } from '#features/home/components/useHomeInviteSurface.generated';
import { anAccount } from '#/test-utils/builders/account';
import { aHome, noHomes } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderScreenOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { homeTestIDs } from '#features/home/testIDs';
import { homeManagementScreens } from '../registration';
import { pullToRefresh } from '#/test-utils/pullToRefresh';

const t = translateIn('home');

const HOME_ID = 'home-1';
const LINK = 'https://souschef.example/join/ABC123';
const SAM = `member-${HOME_ID}-user-2`;

interface HomeShape {
  role?: MembershipRole;
  members?: 1 | 2;
  isJoinLinkEnabled?: boolean;
}

/** The home as read, the person its owner unless `role` says otherwise. */
const homeOf = (shape: HomeShape = {}): HomeShape => shape;

/** The person's homes as the feed has read them: `home`, or none when null. */
const heldHome = (home: HomeShape | null) => {
  if (!home) return noHomes;
  const { role = 'OWNER', members = 2 } = home;
  return aHome({
    id: HOME_ID,
    name: 'Kitchen',
    role,
    members:
      members > 1 ? [{ userId: 'user-2', name: 'Sam', role: 'ADMIN' }] : [],
  });
};

/**
 * The screen over `home`, the person signed in (with an unverified email if
 * said), the invites and join code read online from `server`.
 */
async function openHome({
  home = homeOf(),
  surfaceFails = false,
  server = new EdgeServer(),
  isEmailVerified = true,
  realLinks = false,
}: {
  home?: HomeShape | null;
  surfaceFails?: boolean;
  server?: EdgeServer;
  isEmailVerified?: boolean;
  /** Sends through the app's own links, the offline queue's gate included. */
  realLinks?: boolean;
} = {}) {
  if (surfaceFails) {
    server.fails(
      HomeInviteSurfaceDocument,
      new Error('Network request failed'),
    );
  } else {
    server.answers(HomeInviteSurfaceDocument, {
      home: {
        id: HOME_ID,
        isJoinLinkEnabled: home?.isJoinLinkEnabled ?? true,
        joinCode: 'ABC123',
        joinLink: { universal: LINK },
        invitesConnection: { totalCount: 0, edges: [] },
      },
    });
  }
  renderScreenOnDevice(
    homeManagementScreens.HomeDetail,
    { name: 'HomeDetail', params: { homeId: HOME_ID } },
    {
      from: { name: 'HomeManagement' },
      screens: {
        StorageLocations: standIn,
        UsualStores: standIn,
        HomeDietaryNeeds: standIn,
      },
      seed: [anAccount({ id: 'user-1', isEmailVerified }), heldHome(home)],
      link: server.link,
      realLinks,
    },
  );
  await server.answered(HomeInviteSurfaceDocument);
}

/** Presses a button of the last alert raised. */
async function answerAlert(text: string) {
  const [, , buttons] = jest.mocked(alertService.alert).mock.lastCall ?? [];
  const onPress = buttons?.find(button => button.text === text)?.onPress;
  if (!onPress) throw new Error(`no "${text}" in the last alert`);
  await act(async () => {
    onPress();
  });
}

/** Types a new name into the home's name field and saves it. */
async function rename(typed: string) {
  const user = userEvent.setup();
  await user.press(screen.getByRole('button', { name: t('labels.edit') }));
  const field = screen.getByDisplayValue('Kitchen');
  await user.clear(field);
  await user.type(field, typed);
  await user.press(screen.getByRole('button', { name: t('labels.save') }));
}

/** Opens Sam's settings sheet from his row. */
const openSam = () => userEvent.setup().press(screen.getByText('Sam'));

const flipJoinSwitch = () =>
  userEvent.setup().press(
    screen.getByRole('switch', {
      name: new RegExp(`^${t('homeDetail.labelAllowJoinCode')}`),
    }),
  );

const deleteHomeTitle = () => t('confirmations.deleteHomeTitle');

beforeEach(() => {
  jest.clearAllMocks();
  resetSessionScopedStores();
  useStore.setState({ isOnline: true, apiReachable: null });
});

describe('a home', () => {
  it('shows the home held on the device while its invites cannot be read', async () => {
    await openHome({ surfaceFails: true });

    expect(screen.getByText('Kitchen')).toBeVisible();
    // Unread is not "joining is off": the switch waits for the answer.
    expect(
      screen.queryByText(t('homeDetail.labelAllowJoinCode')),
    ).not.toBeOnTheScreen();
  });

  it('says so when the person reaches no such home', async () => {
    await openHome({ home: null });

    expect(screen.getByText(t('errors.homeNotFound'))).toBeOnTheScreen();
  });

  it('stays on screen through a pull', async () => {
    await openHome();

    await pullToRefresh(screen.getByTestId(homeTestIDs.detailScroll));

    expect(screen.getByText('Kitchen')).toBeVisible();
  });

  it('checks a new name as the API does', async () => {
    await openHome();

    await rename('  ');
    expect(screen.getByText(t('errors.homeNameRequired'))).toBeVisible();

    const user = userEvent.setup();
    await user.type(
      screen.getByPlaceholderText(t('labels.enterHomeName')),
      'Cabin',
    );
    await user.press(screen.getByRole('button', { name: t('labels.save') }));
    expect(
      screen.queryByText(t('errors.homeNameRequired')),
    ).not.toBeOnTheScreen();
  });

  it('names the viewer You', async () => {
    await openHome();

    expect(screen.getByText(t('homeDetail.youLabel'))).toBeOnTheScreen();
  });

  it.each([
    [
      'StorageLocations' as const,
      () => screen.getByText(t('labels.storageLocations')),
    ],
    [
      'UsualStores' as const,
      () => screen.getByTestId(homeTestIDs.usualStoresRow),
    ],
  ])('opens its %s', async (route, row) => {
    await openHome();

    await userEvent.setup().press(row());

    expect(
      screen.getByText(standInText(route, { homeId: HOME_ID })),
    ).toBeVisible();
  });

  it('offers its dietary needs once someone else lives there', async () => {
    await openHome();

    await userEvent
      .setup()
      .press(screen.getByTestId(homeTestIDs.dietaryNeedsRow));

    expect(
      screen.getByText(standInText('HomeDietaryNeeds', { homeId: HOME_ID })),
    ).toBeVisible();
  });

  it('offers no dietary needs to a home of one', async () => {
    await openHome({ home: homeOf({ members: 1 }) });

    expect(
      screen.queryByTestId(homeTestIDs.dietaryNeedsRow),
    ).not.toBeOnTheScreen();
  });
});

describe('its name', () => {
  it('is saved cleaned', async () => {
    const server = new EdgeServer().holds(UpdateHomeDocument);
    await openHome({ server });

    await rename('  Cabin  ');
    await server.receives(UpdateHomeDocument);

    expect(server.requestsFor(UpdateHomeDocument)).toEqual([
      { input: expect.objectContaining({ id: HOME_ID, name: 'Cabin' }) },
    ]);
  });

  it('is not saved blank', async () => {
    const server = new EdgeServer().holds(UpdateHomeDocument);
    await openHome({ server });

    await rename('   ');

    expect(server.requestsFor(UpdateHomeDocument)).toEqual([]);
  });
});

describe('a housemate', () => {
  it('takes the role picked', async () => {
    const server = new EdgeServer().holds(UpdateMembershipDocument);
    await openHome({ server });

    await openSam();
    await userEvent
      .setup()
      .press(screen.getByRole('radio', { name: t('labels.guest') }));
    await server.receives(UpdateMembershipDocument);

    expect(server.requestsFor(UpdateMembershipDocument)).toEqual([
      { input: expect.objectContaining({ id: SAM, role: 'GUEST' }) },
    ]);
  });

  it('takes a permission as switched', async () => {
    const server = new EdgeServer().holds(UpdateMembershipDocument);
    await openHome({ server });

    await openSam();
    await userEvent
      .setup()
      .press(screen.getByRole('switch', { name: t('labels.canAddItems') }));
    await server.receives(UpdateMembershipDocument);

    expect(server.requestsFor(UpdateMembershipDocument)).toEqual([
      { input: expect.objectContaining({ id: SAM, canAddItems: false }) },
    ]);
  });
});

describe('joining by link', () => {
  it('is opened by minting a link', async () => {
    const server = new EdgeServer().holds(EnableHomeJoinLinkDocument);
    await openHome({ home: homeOf({ isJoinLinkEnabled: false }), server });

    await flipJoinSwitch();
    await server.receives(EnableHomeJoinLinkDocument);

    expect(server.requestsFor(EnableHomeJoinLinkDocument)).toEqual([
      { input: { id: HOME_ID, version: 1 } },
    ]);
  });

  it('asks for a verified email before opening', async () => {
    const server = new EdgeServer().holds(EnableHomeJoinLinkDocument);
    await openHome({
      home: homeOf({ isJoinLinkEnabled: false }),
      server,
      isEmailVerified: false,
    });

    await flipJoinSwitch();

    expect(alertService.alert).toHaveBeenCalledWith(
      t('auth.verifyToCollaborateTitle'),
      t('auth.verifyToCollaborateMessage'),
      expect.any(Array),
    );
    expect(server.requestsFor(EnableHomeJoinLinkDocument)).toEqual([]);
  });

  it('closes with no verified email', async () => {
    const server = new EdgeServer().holds(DisableHomeJoinLinkDocument);
    await openHome({ server, isEmailVerified: false });

    await flipJoinSwitch();
    await server.receives(DisableHomeJoinLinkDocument);

    expect(server.requestsFor(DisableHomeJoinLinkDocument)).toEqual([
      { input: { id: HOME_ID, version: 1 } },
    ]);
  });
});

describe('its join code', () => {
  it('is copied', async () => {
    await openHome();

    await userEvent
      .setup()
      .press(screen.getByLabelText(t('homeDetail.labelJoinCode')));

    expect(Clipboard.setString).toHaveBeenCalledWith('ABC123');
  });

  it("is shared as the server's link", async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({
      action: Share.sharedAction,
      activityType: undefined,
    });
    await openHome();

    await userEvent.setup().press(screen.getByLabelText(t('labels.shareLink')));

    expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: LINK }));
  });

  it('is replaced once confirmed', async () => {
    const server = new EdgeServer().holds(RotateHomeJoinCodeDocument);
    await openHome({ server });

    await userEvent
      .setup()
      .press(screen.getByLabelText(t('homeDetail.rotateJoinCodeConfirm')));
    await answerAlert(t('homeDetail.rotateJoinCodeConfirm'));
    await server.receives(RotateHomeJoinCodeDocument);

    expect(server.requestsFor(RotateHomeJoinCodeDocument)).toEqual([
      { input: { id: HOME_ID } },
    ]);
  });

  it('is not shown while joining is off', async () => {
    await openHome({ home: homeOf({ isJoinLinkEnabled: false }) });

    expect(screen.queryByText('ABC123')).not.toBeOnTheScreen();
  });
});

describe('a member who cannot manage it', () => {
  it('sees its name, but no rename, join switch or code', async () => {
    await openHome({ home: homeOf({ role: 'MEMBER' }) });

    expect(screen.getByText('Kitchen')).toBeVisible();
    expect(
      screen.queryByRole('button', { name: t('labels.edit') }),
    ).not.toBeOnTheScreen();
    expect(
      screen.queryByText(t('homeDetail.labelAllowJoinCode')),
    ).not.toBeOnTheScreen();
    expect(screen.queryByText('ABC123')).not.toBeOnTheScreen();
  });
});

describe('ownership', () => {
  it('is handed over once confirmed', async () => {
    const server = new EdgeServer().holds(TransferHomeOwnershipDocument);
    await openHome({ server });

    await openSam();
    await userEvent
      .setup()
      .press(screen.getByRole('button', { name: t('homeDetail.makeOwner') }));
    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('homeDetail.transferOwnershipTitle'),
      t('homeDetail.transferOwnershipMessage', { name: 'Sam' }),
      expect.any(Array),
    );
    await answerAlert(t('homeDetail.transferOwnershipConfirm'));
    await server.receives(TransferHomeOwnershipDocument);

    expect(server.requestsFor(TransferHomeOwnershipDocument)).toEqual([
      { input: { id: HOME_ID, newOwnerId: 'user-2' } },
    ]);
  });
});

describe('leaving', () => {
  it('is not offered to the owner', async () => {
    await openHome();

    expect(screen.queryByText(t('labels.leaveHome'))).not.toBeOnTheScreen();
  });

  it('closes the home once it stands', async () => {
    const server = new EdgeServer().answers(LeaveHomeDocument, {
      leaveHome: {
        __typename: 'LeaveHomePayload',
        converged: false,
        membership: { id: `member-${HOME_ID}` },
      },
    });
    await openHome({ home: homeOf({ role: 'MEMBER' }), server });

    await userEvent.setup().press(screen.getByText(t('labels.leaveHome')));
    await answerAlert(t('labels.leave'));
    await server.answered(LeaveHomeDocument);
    await act(async () => undefined);

    expect(screen.getByText(standInText('HomeManagement'))).toBeVisible();
  });

  it('says it needs a connection offline, sends nothing, and stays', async () => {
    const server = new EdgeServer();
    await openHome({
      home: homeOf({ role: 'MEMBER' }),
      server,
      realLinks: true,
    });
    act(() => {
      useStore.setState({ isOnline: false, apiReachable: null });
    });

    await userEvent.setup().press(screen.getByText(t('labels.leaveHome')));
    await answerAlert(t('labels.leave'));
    await act(async () => undefined);

    expect(server.requestsFor(LeaveHomeDocument)).toEqual([]);
    expect(alertService.alert).toHaveBeenLastCalledWith(
      expect.any(String),
      t('errors.codes.needsConnection'),
    );
    expect(screen.getByText(t('labels.leaveHome'))).toBeVisible();
  });

  it('stays when it is refused', async () => {
    const server = new EdgeServer().answers(LeaveHomeDocument, {
      leaveHome: {
        __typename: 'ForbiddenError',
        code: ErrorCode.Forbidden,
        disposition: ErrorDisposition.Fail,
        message: 'No',
      },
    });
    await openHome({ home: homeOf({ role: 'MEMBER' }), server });

    await userEvent.setup().press(screen.getByText(t('labels.leaveHome')));
    await answerAlert(t('labels.leave'));
    await server.answered(LeaveHomeDocument);
    await act(async () => undefined);

    expect(screen.getByText(t('labels.leaveHome'))).toBeVisible();
  });
});

describe('deleting', () => {
  it('is offered to the owner alone', async () => {
    await openHome({ home: homeOf({ role: 'ADMIN' }) });

    expect(screen.queryByText(deleteHomeTitle())).not.toBeOnTheScreen();
    expect(screen.getByText(t('labels.leaveHome'))).toBeOnTheScreen();
  });

  it('closes the home once it stands', async () => {
    const server = new EdgeServer().answers(DeleteHomeDocument, {
      deleteHome: {
        __typename: 'DeleteHomePayload',
        converged: false,
        home: { id: HOME_ID },
      },
    });
    await openHome({ server });

    await userEvent.setup().press(screen.getByText(deleteHomeTitle()));
    await answerAlert(t('labels.delete'));
    await server.answered(DeleteHomeDocument);
    await act(async () => undefined);

    expect(server.requestsFor(DeleteHomeDocument)).toEqual([
      { input: { id: HOME_ID } },
    ]);
    expect(screen.getByText(standInText('HomeManagement'))).toBeVisible();
  });

  it('stays when it is refused, saying so once', async () => {
    const server = new EdgeServer().answers(DeleteHomeDocument, {
      deleteHome: {
        __typename: 'ForbiddenError',
        code: ErrorCode.Forbidden,
        disposition: ErrorDisposition.Fail,
        message: 'No',
      },
    });
    await openHome({ server });

    await userEvent.setup().press(screen.getByText(deleteHomeTitle()));
    await answerAlert(t('labels.delete'));
    await server.answered(DeleteHomeDocument);
    await act(async () => undefined);

    expect(screen.getByText(deleteHomeTitle())).toBeVisible();
    // The confirmation, then exactly one refusal.
    expect(alertService.alert).toHaveBeenCalledTimes(2);
  });

  it('moves the selection off a home the server says is already gone', async () => {
    const server = new EdgeServer().answers(DeleteHomeDocument, {
      deleteHome: { __typename: 'NotFoundError', code: ErrorCode.NotFound },
    });
    await openHome({ server });
    expect(useStore.getState().selectedHomeId).toBe(HOME_ID);

    await userEvent.setup().press(screen.getByText(deleteHomeTitle()));
    await answerAlert(t('labels.delete'));
    await server.answered(DeleteHomeDocument);
    await act(async () => undefined);

    expect(useStore.getState().selectedHomeId).toBeNull();
    expect(screen.getByText(standInText('HomeManagement'))).toBeVisible();
  });
});
