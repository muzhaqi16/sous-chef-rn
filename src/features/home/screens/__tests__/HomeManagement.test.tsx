import {
  act,
  fireEvent,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { deviceStore } from '#/test-utils/builders/deviceClient';
import { aHome } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderScreenOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import type { MembershipRole } from '#entities/home/domain/home';
import { translateIn } from '#i18n';
import { useStore } from '#store';
import { alertService } from '#services/alertService';
import { ErrorCode, ErrorDisposition } from '#graphql/generated/schemaTypes';
import {
  CreateHomeDocument,
  InviteToHomeDocument,
  JoinHomeByCodeDocument,
  ShareLinkPreviewDocument,
} from '#operations/home/home.generated';
import { MarkHomeAsDefaultDocument } from '#operations/home/userSettings.generated';
import { CreatePantryDocument } from '#entities/pantryItem/pantryWrites.generated';
import { homeTestIDs } from '#features/home/testIDs';
import { kitTestIDs } from '#components/testIDs';
import { isRecord } from '#utils/isRecord';
import { homeManagementScreens } from '../registration';

const t = translateIn('home');

/** The screen as the app opens it, a home's details a stand-in. */
const openScreen = (options: Parameters<typeof renderScreenOnDevice>[2]) =>
  renderScreenOnDevice(
    homeManagementScreens.HomeManagement,
    { name: 'HomeManagement' },
    { screens: { HomeDetail: standIn }, ...options },
  );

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
  isEmailVerified = true,
}: {
  homes?: Held[];
  held?: boolean;
  server?: EdgeServer;
  isEmailVerified?: boolean;
} = {}) {
  const seed: Seed[] = [
    anAccount({
      id: 'user-1',
      isEmailVerified,
      defaultHomeId: homes.find(home => home.isDefault)?.id ?? null,
    }),
    ...(held
      ? homes.map(({ id, name, role }) => aHome({ id, name, role }))
      : []),
  ];
  openScreen({ seed, link: server.link });
}

const cardOf = (homeId: string) => screen.getByTestId(homeTestIDs.card(homeId));

/** The tint a card lights up in, which shows at full opacity. */
const tintOf = (homeId: string) =>
  within(cardOf(homeId)).getByTestId(kitTestIDs.rowCardTint);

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

/** The tab that switches the open form. */
const formTab = (mode: 'modeCreate' | 'modeJoin') =>
  screen.getByRole('tab', { name: t(`homeManagement.${mode}`) });

const joinMode = async (user: ReturnType<typeof userEvent.setup>) => {
  await openForm(user);
  await user.press(formTab('modeJoin'));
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

    const [first, second] = screen.getAllByRole('button', {
      name: /^(Kitchen|Cabin), /,
    });
    expect(first).toHaveAccessibleName(/^Cabin, /);
    expect(second).toHaveAccessibleName(/^Kitchen, /);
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

    expect(
      screen.getByText(standInText('HomeDetail', { homeId: CABIN.id })),
    ).toBeVisible();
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
    const user = userEvent.setup();

    await user.press(
      within(cardOf(CABIN.id)).getByLabelText(t('labels.inviteMemberToHome')),
    );
    const email = screen.getByPlaceholderText(t('inviteUser.emailPlaceholder'));
    expect(email).toBeVisible();
    await user.type(email, 'sam@example.com');
    await user.press(
      screen.getByRole('radio', { name: new RegExp(`^${t('labels.admin')}`) }),
    );
    await user.press(
      screen.getByRole('button', { name: t('inviteUser.submit') }),
    );
    await server.receives(InviteToHomeDocument);

    expect(server.requestsFor(InviteToHomeDocument)).toEqual([
      { input: { homeId: CABIN.id, email: 'sam@example.com', role: 'ADMIN' } },
    ]);
  });

  it('asks for a verified email first', async () => {
    openHomes({ isEmailVerified: false });

    await userEvent
      .setup()
      .press(
        within(cardOf(CABIN.id)).getByLabelText(t('labels.inviteMemberToHome')),
      );

    askedToVerify();
    expect(
      screen.queryByPlaceholderText(t('inviteUser.emailPlaceholder')),
    ).not.toBeOnTheScreen();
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
        input: expect.objectContaining({
          name: 'Loft',
          isJoinLinkEnabled: true,
        }),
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
    openHomes({ isEmailVerified: false });

    await openForm(userEvent.setup());

    expect(
      screen.getByRole('checkbox', { name: t('createHome.allowJoinCode') }),
    ).not.toBeChecked();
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
  it('has a tab of its own, selected while its form is shown', async () => {
    openHomes();
    const user = userEvent.setup();

    await openForm(user);
    expect(formTab('modeCreate')).toBeSelected();
    expect(formTab('modeJoin')).not.toBeSelected();

    await user.press(formTab('modeJoin'));
    expect(formTab('modeJoin')).toBeSelected();
    expect(
      screen.getByPlaceholderText(t('labels.enterJoinCode')),
    ).toBeOnTheScreen();
  });

  it('previews a code once it is long enough, joins it, and closes the form', async () => {
    const server = new EdgeServer()
      .answersFrom(ShareLinkPreviewDocument, ({ code }) => ({
        shareLinkPreview: {
          targetType: 'HOME_JOIN',
          name: code === 'ABCD' ? 'Loft' : 'Cabin',
          memberCount: 3,
          isAlreadyMember: code !== 'ABCD',
        },
      }))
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
    expect(server.requestsFor(ShareLinkPreviewDocument)).toEqual([]);
    fireEvent.changeText(code, 'MINE');
    fireEvent(code, 'blur');
    await server.answered(ShareLinkPreviewDocument);
    expect(screen.getByText(t('joinHome.alreadyInThisHome'))).toBeOnTheScreen();
    fireEvent.changeText(code, 'abcd');
    fireEvent(code, 'blur');
    await server.answered(ShareLinkPreviewDocument, 2);
    expect(screen.getByText('Loft')).toBeOnTheScreen();
    expect(screen.queryByText(t('joinHome.alreadyInThisHome'))).toBeNull();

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
    openHomes({ server, isEmailVerified: false });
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
  afterEach(() => {
    jest.useRealTimers();
  });

  it('highlights it once the change stands, for a moment', async () => {
    jest.useFakeTimers();
    const server = new EdgeServer().answers(MarkHomeAsDefaultDocument, {
      markHomeAsDefault: {
        __typename: 'MarkHomeAsDefaultPayload',
        userSettings: { user: { id: 'user-1', defaultHomeId: CABIN.id } },
        defaultPantry: null,
      },
    });
    openHomes({ server });

    await userEvent
      .setup({ advanceTimers: jest.advanceTimersByTime })
      .press(within(cardOf(CABIN.id)).getByLabelText(t('labels.setDefault')));
    await server.answered(MarkHomeAsDefaultDocument);
    await act(async () => undefined);

    expect(tintOf(CABIN.id)).toHaveStyle({ opacity: 1 });

    await act(() => jest.advanceTimersByTimeAsync(2000));

    expect(tintOf(CABIN.id)).toHaveStyle({ opacity: 0 });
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
    expect(tintOf(CABIN.id)).toHaveStyle({ opacity: 0 });
  });
});

describe('where the device’s store did not open', () => {
  const openUnavailable = () => openScreen({ storeOpens: false });

  it('says storage is unavailable in place of the homes', () => {
    openUnavailable();

    expect(screen.getByTestId(kitTestIDs.stateUnavailable)).toBeOnTheScreen();
    expect(screen.getByText(t('dataState.unavailableTitle'))).toBeOnTheScreen();
    expect(
      screen.queryByTestId(homeTestIDs.managementScroll),
    ).not.toBeOnTheScreen();
  });

  it('opens the store again on Try again, and shows the screen', async () => {
    openUnavailable();

    await userEvent.setup().press(screen.getByText(t('labels.tryAgain')));
    // The screen's own reads, mounted by the press, settle.
    await act(async () => undefined);

    expect(
      screen.queryByTestId(kitTestIDs.stateUnavailable),
    ).not.toBeOnTheScreen();
    expect(screen.getByTestId(homeTestIDs.managementScroll)).toBeOnTheScreen();
    expect(deviceStore()).toEqual({ opens: 2, removed: 0 });
  });

  it('removes the store’s file on Reset device data, then opens it anew', async () => {
    openUnavailable();

    await userEvent
      .setup()
      .press(screen.getByText(t('labels.resetDeviceData')));
    await act(async () => undefined);

    expect(screen.getByTestId(homeTestIDs.managementScroll)).toBeOnTheScreen();
    expect(deviceStore()).toEqual({ opens: 2, removed: 1 });
  });
});
