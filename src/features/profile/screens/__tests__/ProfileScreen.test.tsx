import React from 'react';
import { act, screen, userEvent } from '@testing-library/react-native';
import { anAccount, type ProfileSeed } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import {
  EdgeServer,
  renderOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import {
  aRefusedWrite,
  aWaitingWrite,
} from '#/test-utils/builders/waitingWrites';
import { useStore } from '#store';
import { changeLanguage, getResolvedLanguage, translateIn } from '#i18n';
import { Environment } from '#utils/environment';
import { authService } from '#services/authService';
import { profileTestIDs } from '#features/profile/testIDs';
import { alertService } from '#services/alertService';
import { biometricService } from '#services/biometric/deviceCredential';
import { authoritativeBiometryName } from '#components/organisms/biometric/biometryLabel';
import { theReference } from '#/test-utils/builders/reference';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { ProfileScreen } from '../ProfileScreen';

const t = translateIn('profile');

const ME = 'user-1';

const PROFILE: ProfileSeed = { firstName: 'Ana', lastName: 'Lima' };

/** The currencies the profile offers, as the device holds them. */
const CURRENCIES = theReference({
  currencies: [
    { id: 'cur-usd', currencyCode: 'USD', name: 'US Dollar', isActive: true },
    { id: 'cur-eur', currencyCode: 'EUR', name: 'Euro', isActive: true },
  ],
});

/** The screens the profile opens that its cases follow it to. */
const reached = {
  ProfilePhotoUpload: standIn,
  PersonalInformation: standIn,
  DietaryProfile: standIn,
  VerifyEmail: standIn,
  ChangesNotSaved: standIn,
  DeleteAccount: standIn,
};

/** The signed-in person's profile screen, over `server`. */
async function openProfile({
  profile = PROFILE,
  canAccessDevTools,
  server = new EdgeServer(),
  holdsCurrencies = true,
}: {
  profile?: ProfileSeed;
  canAccessDevTools?: boolean;
  server?: EdgeServer;
  holdsCurrencies?: boolean;
} = {}) {
  renderOnDevice(<ProfileScreen />, {
    screens: reached,
    seed: [
      anAccount({ profile, canAccessDevTools }),
      ...(holdsCurrencies ? [CURRENCIES] : []),
    ],
    link: server.link,
  });
  // The device's biometrics answer a few promise turns after mount.
  await act(async () => undefined);
  return server;
}

/** Opens a choice row's sheet and picks an option in it. */
async function pick(row: RegExp, option: RegExp | string) {
  const user = userEvent.setup();
  await user.press(screen.getByRole('button', { name: row }));
  await user.press(screen.getByRole('button', { name: option }));
}

/** The device's biometrics, as the credential service reports them. */
const device = ({
  available = true,
  stored = false,
  forgets = true,
}: { available?: boolean; stored?: boolean; forgets?: boolean } = {}) => {
  jest.spyOn(biometricService, 'getBiometricInfo').mockResolvedValue({
    isAvailable: available,
    biometryType: 'FaceID',
  });
  jest
    .spyOn(biometricService, 'checkStoredCredentials')
    .mockResolvedValue(stored);
  return jest
    .spyOn(biometricService, 'forgetStoredSignIn')
    .mockResolvedValue(forgets);
};

/** Presses a button of the last alert raised. */
async function answerAlert(text: string) {
  const [, , buttons] = jest.mocked(alertService.alert).mock.lastCall ?? [];
  const onPress = buttons?.find(button => button.text === text)?.onPress;
  if (!onPress) throw new Error(`no "${text}" in the last alert`);
  await act(async () => {
    onPress();
  });
}

const FACE_ID = authoritativeBiometryName('FaceID') ?? '';

const signOut = () => jest.spyOn(authService, 'logout').mockResolvedValue();

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(Environment.shouldEnableDebugFeatures).mockReturnValue(false);
  device();
  useStore.setState({
    user: {
      id: ME,
      email: 'cook@example.com',
      isEmailVerified: true,
      isOnboarded: true,
      canAccessDevTools: false,
    },
    isOnline: true,
    apiReachable: true,
  });
});

afterEach(async () => {
  await act(() => changeLanguage('en'));
});

describe('the profile screen', () => {
  it('names the person by their full name and shows their email', async () => {
    await openProfile();

    expect(screen.getByText('Ana Lima')).toBeTruthy();
    expect(screen.getByText('cook@example.com')).toBeTruthy();
  });

  it('names the person by their display name when they have one', async () => {
    await openProfile({ profile: { ...PROFILE, displayName: 'Annie' } });

    expect(screen.getByText('Annie')).toBeTruthy();
  });

  it('opens the photo upload from the avatar', async () => {
    await openProfile();

    await userEvent.setup().press(screen.getByLabelText(t('a11y.changePhoto')));

    expect(screen.getByText(standInText('ProfilePhotoUpload'))).toBeVisible();
  });

  it.each([
    ['personalInformation', 'PersonalInformation'],
    ['dietaryProfile', 'DietaryProfile'],
  ] as const)('opens %s from its row', async (key, opened) => {
    await openProfile();

    await userEvent
      .setup()
      .press(screen.getByTestId(profileTestIDs.menuItem(key)));

    expect(screen.getByText(standInText(opened))).toBeVisible();
  });

  // The session records it on the account (`useRecordAppLanguage`).
  it('switches to a language picked at once', async () => {
    await openProfile();

    await pick(/^Language, /, 'Español');

    expect(getResolvedLanguage()).toBe('es');
    expect(screen.getByText('Español')).toBeVisible();
  });

  it('saves a currency picked', async () => {
    const server = await openProfile({
      server: new EdgeServer().holds(UpdateUserPreferencesDocument),
    });

    await pick(/^Currency, /, /^EUR — Euro/);
    // It asks first: prices already held keep their own currency.
    await answerAlert(t('labels.confirm'));
    await server.receives(UpdateUserPreferencesDocument);

    expect(server.requestsFor(UpdateUserPreferencesDocument)).toMatchObject([
      { input: { regional: { preferredCurrency: 'EUR' } } },
    ]);
  });

  it('says the currencies need a connection, offline, before the device holds them', async () => {
    useStore.setState({ isOnline: false, apiReachable: null });
    await openProfile({ holdsCurrencies: false });

    await userEvent
      .setup()
      .press(screen.getByRole('button', { name: /^Currency, / }));

    expect(screen.getByText(t('dataState.offlineBody'))).toBeVisible();
  });
});

describe('its banners', () => {
  it('ask an unverified address to be verified, and open that', async () => {
    useStore.setState(state => ({
      user: state.user ? { ...state.user, isEmailVerified: false } : null,
    }));
    await openProfile();

    await userEvent
      .setup()
      .press(screen.getByTestId(profileTestIDs.verifyEmailBanner));

    expect(screen.getByText(standInText('VerifyEmail'))).toBeVisible();
  });

  it('show none for a verified address with every change saved', async () => {
    await openProfile();

    expect(
      screen.queryByTestId(profileTestIDs.verifyEmailBanner),
    ).not.toBeOnTheScreen();
    expect(
      screen.queryByTestId(profileTestIDs.changesNotSavedBanner),
    ).not.toBeOnTheScreen();
  });

  it('point at changes not saved, and open them', async () => {
    const server = new EdgeServer();
    await aRefusedWrite(server, { listId: 'l-1', code: 'VALIDATION_FAILED' });
    await openProfile({ server });

    await userEvent
      .setup()
      .press(screen.getByTestId(profileTestIDs.changesNotSavedBanner));

    expect(screen.getByText(standInText('ChangesNotSaved'))).toBeVisible();
  });
});

describe('the developer section', () => {
  const developer = () => screen.queryByText(t('profile.sections.developer'));

  it('is hidden from a release build without dev access', async () => {
    await openProfile();

    expect(developer()).not.toBeOnTheScreen();
    // The other sections stay.
    expect(
      screen.getByTestId(profileTestIDs.menuItem('dietaryProfile')),
    ).toBeTruthy();
  });

  it('shows in a build that enables debug features', async () => {
    jest.mocked(Environment.shouldEnableDebugFeatures).mockReturnValue(true);
    await openProfile();

    expect(developer()).toBeOnTheScreen();
  });

  it('shows for an account with dev-tool access', async () => {
    await openProfile({ canAccessDevTools: true });

    expect(developer()).toBeOnTheScreen();
  });
});

describe('leaving', () => {
  it('signs out from the last row, keeping the biometric sign-in', async () => {
    const logout = signOut();
    await openProfile();

    await userEvent.setup().press(screen.getByTestId(profileTestIDs.logoutRow));

    expect(logout).toHaveBeenCalledWith({ keepBiometricCredentials: true });
  });

  it('signs out, or opens account deletion, from the more menu', async () => {
    const logout = signOut();
    await openProfile();
    const user = userEvent.setup();

    await user.press(screen.getByTestId(profileTestIDs.moreButton));
    await user.press(
      screen.getByRole('menuitem', { name: t('profile.labels.logout') }),
    );
    expect(logout).toHaveBeenCalledTimes(1);

    await user.press(screen.getByTestId(profileTestIDs.moreButton));
    await user.press(
      screen.getByRole('menuitem', { name: t('account.deleteTitle') }),
    );
    expect(screen.getByText(standInText('DeleteAccount'))).toBeVisible();
  });
});

describe('biometric sign-in', () => {
  /** The row, which is the switch. */
  const biometric = () =>
    screen.getByRole('switch', {
      name: new RegExp(`^${t('profile.labels.biometricAuthentication')}, `),
    });
  const enable = () =>
    screen.queryByRole('button', { name: t('labels.enableNow') });

  it('is offered by name once the device says it has it', async () => {
    await openProfile();

    expect(biometric()).not.toBeChecked();
    expect(biometric()).toBeEnabled();
    expect(
      screen.getByText(t('biometrics.useToLogin', { method: FACE_ID })),
    ).toBeVisible();
  });

  it('says the device has none, and does nothing on a tap', async () => {
    device({ available: false });
    await openProfile();

    expect(biometric()).toBeDisabled();
    expect(screen.getByText(t('biometrics.notAvailable'))).toBeVisible();
    await userEvent.setup().press(biometric());
    expect(enable()).not.toBeOnTheScreen();
  });

  it('is offered again to someone who once declined it', async () => {
    useStore.getState().setUserNavigationState(ME, {
      biometricDeclinedPermanently: true,
    });
    await openProfile();

    expect(
      screen.getByText(t('biometrics.tapToEnable', { method: FACE_ID })),
    ).toBeVisible();
  });

  it('is set up on a tap, and on once done, no longer counted declined', async () => {
    useStore.getState().setUserNavigationState(ME, {
      biometricDeclinedPermanently: true,
    });
    jest
      .spyOn(biometricService, 'enrolDeviceCredential')
      .mockResolvedValue('enrolled');
    await openProfile();
    const user = userEvent.setup();

    await user.press(biometric());
    const enableNow = screen.getByRole('button', {
      name: t('labels.enableNow'),
    });
    expect(enableNow).toBeVisible();
    await user.press(enableNow);

    expect(enable()).not.toBeOnTheScreen();
    expect(biometric()).toBeChecked();
    expect(
      useStore.getState().getUserNavigationState(ME)
        ?.biometricDeclinedPermanently,
    ).toBe(false);
  });

  it('stays off when its setup is cancelled', async () => {
    await openProfile();
    const user = userEvent.setup();
    await user.press(biometric());

    await user.press(
      screen.getByRole('button', { name: t('biometricSetup.setupLater') }),
    );

    expect(enable()).not.toBeOnTheScreen();
    expect(biometric()).not.toBeChecked();
  });

  it('is turned off once confirmed', async () => {
    const forget = device({ stored: true });
    await openProfile();
    expect(biometric()).toBeChecked();

    await userEvent.setup().press(biometric());
    await answerAlert(t('biometrics.disable'));

    expect(forget).toHaveBeenCalledWith('cook@example.com');
    expect(biometric()).not.toBeChecked();
  });

  it('says so when it cannot be turned off', async () => {
    device({ stored: true, forgets: false });
    await openProfile();

    await userEvent.setup().press(biometric());
    await answerAlert(t('biometrics.disable'));

    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('labels.error'),
      t('biometrics.disableFailed'),
    );
    expect(biometric()).toBeChecked();
  });
});

describe('signing out with changes waiting', () => {
  it('asks first, and signs out only once confirmed', async () => {
    const logout = signOut();
    const server = new EdgeServer();
    await aWaitingWrite(server, { listId: 'l-1' });
    await openProfile({ server });

    await userEvent.setup().press(screen.getByTestId(profileTestIDs.logoutRow));
    expect(logout).not.toHaveBeenCalled();
    await answerAlert(t('profile.labels.logout'));

    expect(logout).toHaveBeenCalledWith({ keepBiometricCredentials: true });
  });
});

describe('without an account', () => {
  /** The same screen, for a person only this phone knows. */
  async function openWithoutAccount() {
    renderOnDevice(<ProfileScreen />, {
      screens: reached,
      seed: [
        anAccount({ id: 'device-1', profile: PROFILE }),
        aDeviceProfile({ id: 'device-1' }),
      ],
    });
    await act(async () => undefined);
  }
  const row = (key: string) =>
    screen.queryByTestId(profileTestIDs.menuItem(key));

  it('says where the data is, and shows no setting only an account has', async () => {
    await openWithoutAccount();

    expect(screen.getByText(t('withoutAccount.keptHereTitle'))).toBeVisible();
    expect(screen.getByText(t('withoutAccount.keptHereBody'))).toBeVisible();
    expect(row('notifications')).toBeNull();
    expect(row('changePassword')).toBeNull();
    expect(row('myReports')).toBeNull();
    expect(row('brandLists')).toBeNull();
    expect(screen.queryByText(t('labels.security'))).toBeNull();
    expect(
      screen.queryByText(t('profile.labels.biometricAuthentication')),
    ).toBeNull();
    expect(screen.queryByTestId(profileTestIDs.logoutRow)).toBeNull();
    expect(row('dietaryProfile')).toBeVisible();
    expect(row('appSettings')).toBeVisible();
  });

  it('opens sign-in once told that the data stays behind', async () => {
    await openWithoutAccount();

    await userEvent
      .setup()
      .press(screen.getByTestId(profileTestIDs.accountRow));
    expect(jest.mocked(alertService.alert).mock.lastCall?.slice(0, 2)).toEqual([
      t('withoutAccount.leaveTitle'),
      t('withoutAccount.leaveBody'),
    ]);
    await answerAlert(t('labels.continue'));

    expect(useStore.getState().navigationState).toBe('auth');
  });

  it.each([
    [
      'the last row',
      async () => {
        await userEvent
          .setup()
          .press(screen.getByTestId(profileTestIDs.deletePhoneDataRow));
      },
    ],
    [
      'the more menu',
      async () => {
        const user = userEvent.setup();
        await user.press(screen.getByTestId(profileTestIDs.moreButton));
        expect(
          screen.queryByRole('menuitem', { name: t('profile.labels.logout') }),
        ).toBeNull();
        await user.press(
          screen.getByRole('menuitem', {
            name: t('withoutAccount.deleteData'),
          }),
        );
      },
    ],
  ])('deletes the data from %s, once confirmed', async (_, press) => {
    await openWithoutAccount();

    await press();
    expect(useStore.getState().deviceProfile).not.toBeNull();
    await answerAlert(t('labels.delete'));

    expect(useStore.getState().deviceProfile).toBeNull();
  });
});
