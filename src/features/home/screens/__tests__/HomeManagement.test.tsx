import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import { renderWithApollo } from '#/test-utils/apolloMockProvider';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import type { MembershipRole } from '#entities/home/domain/home';
import { t } from '#i18n';
import { useStore } from '#store';
import { alertService } from '#services/alertService';
import { ErrorCode, ErrorDisposition } from '#graphql/generated/schemaTypes';
import {
  CreateHomeDocument,
  InviteToHomeDocument,
  JoinHomeByCodeDocument,
  ResolveShareLinkDocument,
} from '#operations/home/home.generated';
import { MarkHomeAsDefaultDocument } from '#operations/home/userSettings.generated';
import { CreatePantryDocument } from '#features/pantry/graphql/pantry.generated';
import { HomeCard } from '#features/home/components/HomeCard';
import { CreateHomeForm } from '#features/home/components/CreateHomeForm';
import { InviteUserModal } from '#features/home/components/InviteUserModal';
import { homeTestIDs } from '#features/home/testIDs';
import { kitTestIDs } from '#components/testIDs';
import { makeCache } from '#apollo/cache';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { requirePlatform } from '#platform/install';
import { heldReplica } from '#replica/heldReplica';
import {
  endReplicaProcess,
  REPLICA_DATABASE,
  restoreReplica,
} from '#replica/localReplica';
import { showReplicaIn } from '#apollo/pendingWrites/pendingWrites';
import { isRecord } from '#utils/isRecord';
import { memoryRowDatabase } from '#/test-utils/memoryPlatform';
import { HomeManagement } from '../HomeManagement';

jest.mock('#hooks/navigation/useAppNavigation');

const mockNav = jest
  .requireMock('#hooks/navigation/useAppNavigation')
  .useAppNavigation();

interface Held {
  id: string;
  name: string;
  isDefault?: boolean;
  /** The person's role in it; its owner by default. */
  role?: MembershipRole;
}

const KITCHEN: Held = { id: 'home-1', name: 'Kitchen', isDefault: true };
const CABIN: Held = { id: 'home-2', name: 'Cabin' };

/**
 * The screen over the homes the device holds (none read yet, unless `held`),
 * the server at the network's edge answering what `server` states.
 */
function openHomes({
  homes = [KITCHEN, CABIN],
  held = true,
  server = new EdgeServer(),
  emailVerified = true,
}: {
  homes?: Held[];
  held?: boolean;
  server?: EdgeServer;
  emailVerified?: boolean;
} = {}) {
  const seed: Seed[] = [
    anAccount({
      id: 'user-1',
      emailVerified,
      defaultHomeId: homes.find(home => home.isDefault)?.id ?? null,
    }),
    ...(held
      ? homes.map(({ id, name, role }) => aHome({ id, name, role }))
      : []),
  ];
  renderOnDevice(<HomeManagement />, { seed, link: server.link });
}

const cardOf = (homeId: string) => {
  const card = screen
    .UNSAFE_getAllByType(HomeCard)
    .find(each => each.props.homeId === homeId);
  if (!card) throw new Error(`no card for ${homeId}`);
  return card;
};

/** Creates what it is asked to, under the id the client minted. */
const creating = () =>
  new EdgeServer()
    .answersFrom(CreateHomeDocument, ({ input }) => ({
      createHome: {
        __typename: 'CreateHomePayload',
        home: { id: isRecord(input) ? String(input.id) : '' },
      },
    }))
    .answersFrom(CreatePantryDocument, ({ input }) => ({
      createPantry: {
        __typename: 'CreatePantryPayload',
        pantry: { id: isRecord(input) ? String(input.id) : '' },
      },
    }));

const openForm = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.press(screen.getByTestId(homeTestIDs.managementAddButton));
};

const joinMode = async (user: ReturnType<typeof userEvent.setup>) => {
  await openForm(user);
  await user.press(screen.getByText(t('homeManagement.modeJoin')));
  return screen.getByPlaceholderText(t('labels.enterJoinCode'));
};

const askedToVerify = () =>
  expect(alertService.alert).toHaveBeenCalledWith(
    t('auth.verifyToCollaborateTitle'),
    t('auth.verifyToCollaborateMessage'),
    expect.any(Array),
  );

beforeEach(() => jest.clearAllMocks());
afterEach(() => useStore.setState({ isOnline: true, apiReachable: true }));

describe('the homes', () => {
  it('are shown from the device offline', () => {
    useStore.setState({ isOnline: false, apiReachable: false });
    openHomes();

    expect(screen.getByText('Kitchen')).toBeOnTheScreen();
    expect(screen.getByText('Cabin')).toBeOnTheScreen();
  });

  it('list the account default first, marked Default', () => {
    openHomes({
      homes: [
        { ...KITCHEN, isDefault: false },
        { ...CABIN, isDefault: true },
      ],
    });

    expect(
      screen.UNSAFE_getAllByType(HomeCard).map(card => card.props.homeId),
    ).toEqual([CABIN.id, KITCHEN.id]);
    expect(
      within(cardOf(CABIN.id)).getByText(t('homeManagement.cardDefault')),
    ).toBeOnTheScreen();
    expect(
      within(cardOf(KITCHEN.id)).queryByText(t('homeManagement.cardDefault')),
    ).not.toBeOnTheScreen();
  });

  it('open a home pressed', async () => {
    openHomes();

    await userEvent.setup().press(screen.getByText('Cabin'));

    expect(mockNav.toHomeDetail).toHaveBeenCalledWith({ homeId: CABIN.id });
  });

  // Deleting lives on the home's details; a card offers only the invite.
  it('offer invite to whoever may, and delete on no card', () => {
    openHomes({
      homes: [
        KITCHEN,
        { ...CABIN, role: 'ADMIN' },
        { id: 'home-3', name: 'Loft', role: 'MEMBER' },
      ],
    });

    expect(screen.queryByText(t('labels.delete'))).not.toBeOnTheScreen();
    expect(
      within(cardOf(KITCHEN.id)).getByLabelText(t('labels.inviteMemberToHome')),
    ).toBeOnTheScreen();
    expect(
      within(cardOf(CABIN.id)).getByLabelText(t('labels.inviteMemberToHome')),
    ).toBeOnTheScreen();
    expect(
      within(cardOf('home-3')).queryByLabelText(t('labels.inviteMemberToHome')),
    ).not.toBeOnTheScreen();
  });
});

describe('an invite', () => {
  it('goes out with the role picked', async () => {
    const server = new EdgeServer().holds(InviteToHomeDocument);
    openHomes({ server });

    await userEvent
      .setup()
      .press(
        within(cardOf(CABIN.id)).getByLabelText(t('labels.inviteMemberToHome')),
      );
    const modal = screen.UNSAFE_getByType(InviteUserModal);
    expect(modal.props.visible).toBe(true);
    act(() => {
      void modal.props.onSubmit('sam@example.com', 'ADMIN');
    });
    await server.receives(InviteToHomeDocument);

    expect(server.requestsFor(InviteToHomeDocument)).toEqual([
      { input: { homeId: CABIN.id, email: 'sam@example.com', role: 'ADMIN' } },
    ]);
  });

  it('asks for a verified email first', async () => {
    openHomes({ emailVerified: false });

    await userEvent
      .setup()
      .press(
        within(cardOf(CABIN.id)).getByLabelText(t('labels.inviteMemberToHome')),
      );

    askedToVerify();
    expect(screen.UNSAFE_getByType(InviteUserModal).props.visible).toBe(false);
  });
});

describe('a new home', () => {
  it('is created as named, and the form closes', async () => {
    const server = creating();
    openHomes({ server });
    const user = userEvent.setup();

    await openForm(user);
    await user.type(
      screen.getByTestId(homeTestIDs.createHomeNameInput),
      'Loft',
    );
    await user.press(screen.getByTestId(homeTestIDs.createHomeSubmitButton));
    await server.answered(CreateHomeDocument);
    await server.answered(CreatePantryDocument);

    expect(server.requestsFor(CreateHomeDocument)).toEqual([
      {
        input: expect.objectContaining({ name: 'Loft', allowJoinCode: true }),
      },
    ]);
    expect(
      screen.queryByTestId(homeTestIDs.createHomeNameInput),
    ).not.toBeOnTheScreen();
  });

  it('keeps the form open when it is refused', async () => {
    const server = new EdgeServer().answers(CreateHomeDocument, {
      createHome: {
        __typename: 'ValidationError',
        code: ErrorCode.ValidationFailed,
        disposition: ErrorDisposition.Fail,
        message: 'No',
        issues: [{ path: 'input.name' }],
      },
    });
    openHomes({ server });
    const user = userEvent.setup();

    await openForm(user);
    await user.type(
      screen.getByTestId(homeTestIDs.createHomeNameInput),
      'Loft',
    );
    await user.press(screen.getByTestId(homeTestIDs.createHomeSubmitButton));
    await server.answered(CreateHomeDocument);

    expect(alertService.alert).toHaveBeenCalled();
    expect(
      screen.getByTestId(homeTestIDs.createHomeNameInput),
    ).toBeOnTheScreen();
  });

  it('offers no join code to an unverified email', async () => {
    openHomes({ emailVerified: false });

    await openForm(userEvent.setup());

    expect(
      screen.UNSAFE_getByType(CreateHomeForm).props.joinCodeAvailable,
    ).toBe(false);
  });

  it('can be started before the homes are held', async () => {
    openHomes({ held: false });

    await openForm(userEvent.setup());

    expect(
      screen.getByTestId(homeTestIDs.createHomeNameInput),
    ).toBeOnTheScreen();
  });

  it('starts again in create mode after a cancel', async () => {
    openHomes();
    const user = userEvent.setup();

    await joinMode(user);
    await user.press(screen.getByText(t('labels.cancel')));
    await openForm(user);

    expect(
      screen.getByTestId(homeTestIDs.createHomeNameInput),
    ).toBeOnTheScreen();
  });
});

describe('joining by code', () => {
  it('previews a code once it is long enough, joins it, and closes the form', async () => {
    const server = new EdgeServer()
      .answers(ResolveShareLinkDocument, {
        resolveShareLink: {
          targetType: 'HOME_JOIN',
          name: 'Loft',
          memberCount: 3,
        },
      })
      .answers(JoinHomeByCodeDocument, {
        joinHomeByCode: {
          __typename: 'JoinHomeByCodePayload',
          membership: { id: 'member-9', home: { id: 'home-9' } },
        },
      });
    openHomes({ server });
    const user = userEvent.setup();
    const code = await joinMode(user);

    fireEvent.changeText(code, 'ABC');
    fireEvent(code, 'blur');
    expect(server.requestsFor(ResolveShareLinkDocument)).toEqual([]);
    fireEvent.changeText(code, 'ABCD');
    fireEvent(code, 'blur');
    await server.answered(ResolveShareLinkDocument);
    expect(screen.getByText('Loft')).toBeOnTheScreen();

    await user.press(screen.getByText(t('homeManagement.join')));
    await server.answered(JoinHomeByCodeDocument);
    await act(async () => undefined);

    expect(server.requestsFor(JoinHomeByCodeDocument)).toEqual([
      { input: { joinCode: 'ABCD' } },
    ]);
    expect(
      screen.queryByPlaceholderText(t('labels.enterJoinCode')),
    ).not.toBeOnTheScreen();
  });

  it('asks for a verified email first', async () => {
    const server = new EdgeServer().holds(JoinHomeByCodeDocument);
    openHomes({ server, emailVerified: false });
    const user = userEvent.setup();

    fireEvent.changeText(await joinMode(user), 'ABCD');
    await user.press(screen.getByText(t('homeManagement.join')));

    askedToVerify();
    expect(server.requestsFor(JoinHomeByCodeDocument)).toEqual([]);
  });

  it('asks for a code on the field when Join is pressed without one', async () => {
    const server = new EdgeServer().holds(JoinHomeByCodeDocument);
    openHomes({ server });
    const user = userEvent.setup();

    fireEvent.changeText(await joinMode(user), '   ');
    await user.press(screen.getByText(t('homeManagement.join')));

    expect(
      screen.getByText(t('labels.pleaseEnterAJoinCode')),
    ).toBeOnTheScreen();
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(server.requestsFor(JoinHomeByCodeDocument)).toEqual([]);
  });
});

describe('making a home the default', () => {
  it('highlights it once the change stands', async () => {
    const server = new EdgeServer().answers(MarkHomeAsDefaultDocument, {
      markHomeAsDefault: {
        __typename: 'MarkHomeAsDefaultPayload',
        settings: { user: { id: 'user-1', defaultHomeId: CABIN.id } },
        defaultPantry: null,
      },
    });
    openHomes({ server });

    await userEvent
      .setup()
      .press(within(cardOf(CABIN.id)).getByLabelText(t('labels.setDefault')));
    await server.answered(MarkHomeAsDefaultDocument);
    await act(async () => undefined);

    expect(cardOf(CABIN.id).props.isHighlighted).toBe(true);
  });

  it('does not highlight one refused, and says so', async () => {
    const server = new EdgeServer().answers(MarkHomeAsDefaultDocument, {
      markHomeAsDefault: {
        __typename: 'NotFoundError',
        code: ErrorCode.NotFound,
        disposition: ErrorDisposition.Fail,
        message: 'Gone',
        resource: 'Home',
        resourceId: CABIN.id,
      },
    });
    openHomes({ server });

    await userEvent
      .setup()
      .press(within(cardOf(CABIN.id)).getByLabelText(t('labels.setDefault')));
    await server.answered(MarkHomeAsDefaultDocument);
    await act(async () => undefined);

    expect(alertService.alert).toHaveBeenCalled();
    expect(cardOf(CABIN.id).props.isHighlighted).toBe(false);
  });
});

describe('where the device’s store did not open', () => {
  /** Launch's restore, its open failing once, then the screen. */
  const openUnavailable = () => {
    jest
      .spyOn(requirePlatform('rowDatabase'), 'open')
      .mockImplementationOnce(() => {
        throw new Error('disk I/O error');
      });
    const cache = makeCache();
    restoreReplica(REPLICA_SCOPES, ROW_MUTATORS, showReplicaIn(cache));
    renderWithApollo(<HomeManagement />, { cache, operationMocks: [] });
  };

  afterEach(() => {
    // Unmounted first: ending the process clears the failure, and the gate
    // would mount the screen after the test.
    screen.unmount();
    endReplicaProcess();
    jest.restoreAllMocks();
  });

  it('says storage is unavailable in place of the homes', () => {
    openUnavailable();

    expect(screen.getByTestId(kitTestIDs.stateUnavailable)).toBeTruthy();
    expect(screen.getByText(t('dataState.unavailableTitle'))).toBeTruthy();
    expect(
      screen.queryByTestId(homeTestIDs.managementScroll),
    ).not.toBeOnTheScreen();
  });

  it('opens the store again on Try again, and shows the screen', async () => {
    openUnavailable();

    await userEvent.setup().press(screen.getByText(t('labels.tryAgain')));
    // The screen's own reads, mounted by the press, settle.
    await act(async () => undefined);

    expect(heldReplica()).not.toBeNull();
    expect(
      screen.queryByTestId(kitTestIDs.stateUnavailable),
    ).not.toBeOnTheScreen();
    expect(screen.getByTestId(homeTestIDs.managementScroll)).toBeTruthy();
  });

  it('removes the store’s file on Reset device data, then opens it anew', async () => {
    memoryRowDatabase()
      .open(REPLICA_DATABASE)
      .connection.run('CREATE TABLE IF NOT EXISTS left_behind (id TEXT)');
    const remove = jest.spyOn(requirePlatform('rowDatabase'), 'remove');
    openUnavailable();

    await userEvent
      .setup()
      .press(screen.getByText(t('labels.resetDeviceData')));
    await act(async () => undefined);

    expect(remove).toHaveBeenCalledWith(REPLICA_DATABASE);
    expect(
      heldReplica()?.read(
        "SELECT name FROM sqlite_master WHERE name = 'left_behind'",
      ),
    ).toEqual([]);
    expect(screen.getByTestId(homeTestIDs.managementScroll)).toBeTruthy();
  });
});
