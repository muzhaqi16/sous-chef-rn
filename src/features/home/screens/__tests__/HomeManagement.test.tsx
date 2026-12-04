import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import {
  inputOf,
  recordMock,
  renderWithApollo,
  seedFragment,
  type MockDataFor,
} from '#/test-utils/apolloMockProvider';
import { operationLog } from '#/test-utils/operationLog';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { useStore } from '#store';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import {
  ErrorCode,
  ErrorDisposition,
  MembershipRole,
  ShareLinkTargetType,
} from '#graphql/generated/schemaTypes';
import {
  CreateHomeDocument,
  InviteToHomeDocument,
  JoinHomeByCodeDocument,
  ResolveShareLinkDocument,
} from '#operations/home/home.generated';
import { MarkHomeAsDefaultDocument } from '#operations/home/userSettings.generated';
import { CreatePantryDocument } from '#features/pantry/graphql/pantry.generated';
import { SubScreen } from '#components/templates/SubScreen';
import { HomeCard } from '#features/home/components/HomeCard';
import { CreateHomeForm } from '#features/home/components/CreateHomeForm';
import { InviteUserModal } from '#features/home/components/InviteUserModal';
import { homeTestIDs } from '#features/home/testIDs';
import { kitTestIDs } from '#components/testIDs';
import { makeCache } from '#apollo/cache';
import { feedEngine } from '#apollo/feed/feedEngine';
import { UseDefaultHomeId_UserFragmentDoc } from '#features/home/hooks/useDefaultHomeId.generated';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { requirePlatform } from '#platform/install';
import { heldReplica } from '#replica/heldReplica';
import {
  endReplicaProcess,
  REPLICA_DATABASE,
  restoreReplica,
} from '#replica/localReplica';
import { memoryRowDatabase } from '#/test-utils/memoryPlatform';
import { HomeManagement } from '../HomeManagement';

jest.mock('#hooks/navigation/useAppNavigation');

const mockNav = jest
  .requireMock('#hooks/navigation/useAppNavigation')
  .useAppNavigation();

let log = operationLog();

interface Held {
  id: string;
  name: string;
  isDefault?: boolean;
  role?: MembershipRole;
  canInviteOthers?: boolean;
}

const KITCHEN: Held = { id: 'home-1', name: 'Kitchen', isDefault: true };
const CABIN: Held = { id: 'home-2', name: 'Cabin' };

let rowsOpen = false;

/** The account default, as sign-in and the settings read state it. */
const accountDefault = (homeId: string | null) => {
  const cache = makeCache();
  seedFragment(cache, {
    fragment: UseDefaultHomeId_UserFragmentDoc,
    fragmentName: 'useDefaultHomeId_user',
    data: { __typename: 'User', id: 'user-1', defaultHomeId: homeId },
  });
  return cache;
};

/**
 * The homes the feed has read, the person holding the role stated in each
 * (owner by default); `held: false` before the feed has read them.
 */
async function openHomes({
  homes = [KITCHEN, CABIN],
  held = true,
  answers = [],
}: {
  homes?: Held[];
  held?: boolean;
  answers?: ReturnType<typeof recordMock>[];
} = {}) {
  openReplicaForSeeds();
  rowsOpen = true;
  if (held) {
    holdHomes(
      homes.map(({ id, name, role, canInviteOthers = true }) => ({
        id,
        name,
        role,
        rights: { canInviteOthers },
      })),
    );
  }
  renderWithApollo(<HomeManagement />, {
    cache: accountDefault(homes.find(home => home.isDefault)?.id ?? null),
    links: [log.link],
    operationMocks: answers.map(answer => answer.mock),
  });
  await act(async () => undefined);
}

const cardOf = (homeId: string) => {
  const card = screen
    .UNSAFE_getAllByType(HomeCard)
    .find(each => each.props.homeId === homeId);
  if (!card) throw new Error(`no card for ${homeId}`);
  return card;
};

const idOf = (vars: Record<string, unknown>) => {
  const { id } = inputOf(vars);
  if (typeof id !== 'string') throw new Error('sent with no id');
  return id;
};

const created = () =>
  recordMock(CreateHomeDocument, {
    dataFor: (vars): MockDataFor<typeof CreateHomeDocument> => ({
      createHome: {
        __typename: 'CreateHomePayload',
        home: {
          __typename: 'Home',
          id: idOf(vars),
          // A new home has no invites, and no member but its creator.
          invitesConnection: { edges: [], totalCount: 0 },
          membersConnection: { edges: [], totalCount: 1 },
        },
      },
    }),
  });

const pantryCreated = () =>
  recordMock(CreatePantryDocument, {
    dataFor: (vars): MockDataFor<typeof CreatePantryDocument> => ({
      createPantry: {
        __typename: 'CreatePantryPayload',
        pantry: { __typename: 'Pantry', id: idOf(vars) },
      },
    }),
  });

const openForm = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.press(screen.getByTestId(homeTestIDs.managementAddButton));
};

const joinMode = async (user: ReturnType<typeof userEvent.setup>) => {
  await openForm(user);
  await user.press(screen.getByText(t('homeManagement.modeJoin')));
  return screen.getByPlaceholderText(t('labels.enterJoinCode'));
};

const unverified = () => {
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'cook@example.com',
      emailVerified: false,
      onBoarded: true,
    },
  });
};

const askedToVerify = () =>
  expect(alertService.alert).toHaveBeenCalledWith(
    t('auth.verifyToCollaborateTitle'),
    t('auth.verifyToCollaborateMessage'),
    expect.any(Array),
  );

beforeEach(() => {
  jest.clearAllMocks();
  log = operationLog();
  resetSessionScopedStores();
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'cook@example.com',
      emailVerified: true,
      onBoarded: true,
    },
    selectedHomeId: null,
    selectedPantryId: null,
    isOnline: true,
    apiReachable: true,
  });
});

afterEach(() => {
  if (rowsOpen) dropReplicaForSeeds();
  rowsOpen = false;
});

describe('the homes', () => {
  it('are shown from the device offline', async () => {
    useStore.setState({ isOnline: false });
    await openHomes();

    expect(screen.getByText('Kitchen')).toBeTruthy();
    expect(screen.getByText('Cabin')).toBeTruthy();
  });

  it('list the server default first, marked Default', async () => {
    useStore.setState({ selectedHomeId: CABIN.id });
    await openHomes({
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
    ).toBeTruthy();
    expect(
      within(cardOf(KITCHEN.id)).queryByText(t('homeManagement.cardDefault')),
    ).not.toBeOnTheScreen();
  });

  it('open a home pressed', async () => {
    await openHomes();

    await userEvent.setup().press(screen.getByText('Cabin'));

    expect(mockNav.toHomeDetail).toHaveBeenCalledWith({ homeId: CABIN.id });
  });

  // Deleting lives on the home's details; a card offers only the invite.
  it('offer invite to whoever may, and delete on no card', async () => {
    await openHomes({
      homes: [
        KITCHEN,
        { ...CABIN, role: MembershipRole.Admin },
        {
          id: 'home-3',
          name: 'Loft',
          role: MembershipRole.Member,
          canInviteOthers: false,
        },
      ],
    });

    expect(screen.queryByText(t('labels.delete'))).not.toBeOnTheScreen();
    expect(
      within(cardOf(KITCHEN.id)).getByLabelText(t('labels.inviteMemberToHome')),
    ).toBeTruthy();
    expect(
      within(cardOf(CABIN.id)).getByLabelText(t('labels.inviteMemberToHome')),
    ).toBeTruthy();
    expect(
      within(cardOf('home-3')).queryByLabelText(t('labels.inviteMemberToHome')),
    ).not.toBeOnTheScreen();
  });

  it('ask the feed again on a pull', async () => {
    const catchUp = jest.spyOn(feedEngine, 'catchUp').mockReturnValue();
    await openHomes();

    await act(async () => {
      screen.UNSAFE_getByType(SubScreen).props.refresh.onRefresh();
    });

    expect(catchUp).toHaveBeenCalled();
    catchUp.mockRestore();
  });
});

describe('an invite', () => {
  it('goes out with the role picked', async () => {
    const invite = recordMock(InviteToHomeDocument, { held: true });
    await openHomes({ answers: [invite] });

    await userEvent
      .setup()
      .press(
        within(cardOf(CABIN.id)).getByLabelText(t('labels.inviteMemberToHome')),
      );
    const modal = screen.UNSAFE_getByType(InviteUserModal);
    expect(modal.props.visible).toBe(true);
    act(() => {
      void modal.props.onSubmit('sam@example.com', MembershipRole.Admin);
    });
    await log.requested(InviteToHomeDocument);

    expect(inputOf(invite.fired[0] ?? {})).toEqual({
      homeId: CABIN.id,
      email: 'sam@example.com',
      role: MembershipRole.Admin,
    });
  });

  it('asks for a verified email first', async () => {
    unverified();
    await openHomes();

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
    const create = created();
    await openHomes({ answers: [create, pantryCreated()] });
    const user = userEvent.setup();

    await openForm(user);
    await user.type(
      screen.getByTestId(homeTestIDs.createHomeNameInput),
      'Loft',
    );
    await user.press(screen.getByTestId(homeTestIDs.createHomeSubmitButton));
    await log.landed(CreateHomeDocument);
    await log.landed(CreatePantryDocument);
    await act(async () => undefined);

    expect(inputOf(create.fired[0] ?? {})).toMatchObject({
      name: 'Loft',
      allowJoinCode: true,
    });
    expect(
      screen.queryByTestId(homeTestIDs.createHomeNameInput),
    ).not.toBeOnTheScreen();
  });

  it('keeps the form open when it is refused', async () => {
    await openHomes({
      answers: [
        recordMock(CreateHomeDocument, {
          data: {
            createHome: {
              __typename: 'ValidationError',
              code: ErrorCode.ValidationFailed,
              disposition: ErrorDisposition.Fail,
              message: 'No',
              issues: [{ path: 'input.name' }],
            },
          },
        }),
      ],
    });
    const user = userEvent.setup();

    await openForm(user);
    await user.type(
      screen.getByTestId(homeTestIDs.createHomeNameInput),
      'Loft',
    );
    await user.press(screen.getByTestId(homeTestIDs.createHomeSubmitButton));
    await log.landed(CreateHomeDocument);
    await act(async () => undefined);

    expect(alertService.alert).toHaveBeenCalled();
    expect(screen.getByTestId(homeTestIDs.createHomeNameInput)).toBeTruthy();
  });

  it('offers no join code to an unverified email', async () => {
    unverified();
    await openHomes();

    await openForm(userEvent.setup());

    expect(
      screen.UNSAFE_getByType(CreateHomeForm).props.joinCodeAvailable,
    ).toBe(false);
  });

  it('can be started before the homes are held', async () => {
    await openHomes({ held: false });

    await openForm(userEvent.setup());

    expect(screen.getByTestId(homeTestIDs.createHomeNameInput)).toBeTruthy();
  });

  it('starts again in create mode after a cancel', async () => {
    await openHomes();
    const user = userEvent.setup();

    await joinMode(user);
    await user.press(screen.getByText(t('labels.cancel')));
    await openForm(user);

    expect(screen.getByTestId(homeTestIDs.createHomeNameInput)).toBeTruthy();
  });
});

describe('joining by code', () => {
  it('previews a code once it is long enough, joins it, and closes the form', async () => {
    const preview = recordMock(ResolveShareLinkDocument, {
      data: {
        resolveShareLink: {
          targetType: ShareLinkTargetType.HomeJoin,
          homeId: 'home-9',
          name: 'Loft',
          memberCount: 3,
        },
      },
    });
    const join = recordMock(JoinHomeByCodeDocument, {
      data: {
        joinHomeByCode: {
          __typename: 'JoinHomeByCodePayload',
          membership: {
            __typename: 'Membership',
            id: 'member-9',
            homeId: 'home-9',
          },
        },
      },
    });
    await openHomes({ answers: [preview, join] });
    const user = userEvent.setup();
    const code = await joinMode(user);

    fireEvent.changeText(code, 'ABC');
    fireEvent(code, 'blur');
    expect(preview.fired).toEqual([]);
    fireEvent.changeText(code, 'ABCD');
    fireEvent(code, 'blur');
    await log.landed(ResolveShareLinkDocument);
    expect(screen.getByText('Loft')).toBeTruthy();

    await user.press(screen.getByText(t('homeManagement.join')));
    await log.landed(JoinHomeByCodeDocument);
    await act(async () => undefined);

    expect(inputOf(join.fired[0] ?? {})).toEqual({ joinCode: 'ABCD' });
    expect(
      screen.queryByPlaceholderText(t('labels.enterJoinCode')),
    ).not.toBeOnTheScreen();
  });

  it('asks for a verified email first', async () => {
    unverified();
    const join = recordMock(JoinHomeByCodeDocument, { held: true });
    await openHomes({ answers: [join] });
    const user = userEvent.setup();

    fireEvent.changeText(await joinMode(user), 'ABCD');
    await user.press(screen.getByText(t('homeManagement.join')));

    askedToVerify();
    expect(join.fired).toEqual([]);
  });

  it('asks for a code on the field when Join is pressed without one', async () => {
    const join = recordMock(JoinHomeByCodeDocument, { held: true });
    await openHomes({ answers: [join] });
    const user = userEvent.setup();

    fireEvent.changeText(await joinMode(user), '   ');
    await user.press(screen.getByText(t('homeManagement.join')));

    expect(
      screen.getByText(t('labels.pleaseEnterAJoinCode')),
    ).toBeOnTheScreen();
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(join.fired).toEqual([]);
  });
});

describe('making a home the default', () => {
  it('highlights it once the change stands', async () => {
    await openHomes({
      answers: [
        recordMock(MarkHomeAsDefaultDocument, {
          data: {
            markHomeAsDefault: {
              __typename: 'MarkHomeAsDefaultPayload',
              settings: {
                __typename: 'UserSettings',
                id: 'settings-1',
                user: {
                  __typename: 'User',
                  id: 'user-1',
                  defaultHomeId: CABIN.id,
                },
              },
              defaultPantry: null,
            },
          },
        }),
      ],
    });

    await userEvent
      .setup()
      .press(within(cardOf(CABIN.id)).getByLabelText(t('labels.setDefault')));
    await log.landed(MarkHomeAsDefaultDocument);
    await act(async () => undefined);

    expect(cardOf(CABIN.id).props.isHighlighted).toBe(true);
  });

  it('does not highlight one refused, and says so', async () => {
    await openHomes({
      answers: [
        recordMock(MarkHomeAsDefaultDocument, {
          data: {
            markHomeAsDefault: {
              __typename: 'NotFoundError',
              code: ErrorCode.NotFound,
              disposition: ErrorDisposition.Fail,
              message: 'Gone',
              resource: 'Home',
              resourceId: CABIN.id,
            },
          },
        }),
      ],
    });

    await userEvent
      .setup()
      .press(within(cardOf(CABIN.id)).getByLabelText(t('labels.setDefault')));
    await log.landed(MarkHomeAsDefaultDocument);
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
    restoreReplica(cache, REPLICA_SCOPES, ROW_MUTATORS);
    renderWithApollo(<HomeManagement />, {
      cache,
      links: [log.link],
      operationMocks: [],
    });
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
