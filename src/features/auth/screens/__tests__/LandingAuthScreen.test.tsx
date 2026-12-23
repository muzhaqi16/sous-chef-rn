import React from 'react';
import { act, screen, userEvent } from '@testing-library/react-native';
import { Linking } from 'react-native';
import {
  aDeviceProfile,
  signedInFromThePhone,
} from '#/test-utils/builders/deviceProfile';
import {
  renderOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { recordUpload, uploadTo } from '#store/deviceProfile';
import { getWebAppUrl } from '#utils/environment';
import { LandingAuthScreen } from '../LandingAuthScreen';

const t = translateIn('auth');

/** The landing screen, the auth screens it opens a stand-in. */
const openLanding = (options: Parameters<typeof renderOnDevice>[1] = {}) =>
  renderOnDevice(<LandingAuthScreen />, {
    screens: { Auth: standIn },
    ...options,
  });

const offer = () => screen.queryByText(t('withoutAccount.continue'));
const stage = () => useStore.getState().navigationState;

// Environment is auto-mocked via jest.setup.js. Override `getWebAppUrl` so the
// deep-link assertions resolve to `https://app.example.com/...`.
beforeAll(() => {
  jest
    .mocked(getWebAppUrl)
    .mockImplementation((path = '') => `https://app.example.com${path}`);
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('LandingAuthScreen', () => {
  it('says what the app does', () => {
    openLanding();

    expect(screen.getByTestId('landing-auth-screen')).toBeTruthy();
    expect(screen.getByText('End Waste, Save Time & Money')).toBeTruthy();
    expect(
      screen.getByText(
        "Know what you have, plan what's next, and shop smarter every time.",
      ),
    ).toBeTruthy();
  });

  it.each([
    ['Create account', 'SignUp'],
    ['Sign in', 'Login'],
  ] as const)('opens "%s"', async (label, opened) => {
    openLanding();

    await userEvent.setup().press(screen.getByText(label));

    expect(
      screen.getByText(standInText('Auth', { screen: opened })),
    ).toBeVisible();
  });

  // Each is its own link to its own page, not one target for the whole line.
  it.each([
    [
      'Terms & Conditions',
      'https://app.example.com/terms-of-use/?utm_source=app&utm_medium=in-app&utm_campaign=landing',
    ],
    [
      'Privacy Policy',
      'https://app.example.com/privacy-policy/?utm_source=app&utm_medium=in-app&utm_campaign=landing',
    ],
  ])('offers "%s" as its own link to %s', async (name, url) => {
    const user = userEvent.setup();
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    openLanding();

    await user.press(screen.getByRole('link', { name }));

    expect(openURL).toHaveBeenCalledTimes(1);
    expect(openURL).toHaveBeenCalledWith(url);
    openURL.mockRestore();
  });
});

describe('using the app without an account', () => {
  const on = { buildFlags: { useWithoutAccount: true } };

  beforeEach(() => {
    act(() => {
      useStore.setState({ user: null, navigationState: 'auth' });
    });
  });

  it('says where the data is kept, then opens onboarding', async () => {
    openLanding(on);

    await userEvent
      .setup()
      .press(screen.getByText(t('withoutAccount.continue')));

    expect(stage()).toBe('auth');
    const [title, body, buttons = []] =
      jest.mocked(alertService.alert).mock.lastCall ?? [];
    expect([title, body]).toEqual([
      t('withoutAccount.keptHereTitle'),
      t('withoutAccount.keptHereBody'),
    ]);

    await act(async () => {
      buttons.find(({ text }) => text === t('labels.continue'))?.onPress?.();
    });
    expect(stage()).toBe('onboarding');
  });

  it('is not offered where the build switches it off', () => {
    openLanding({ buildFlags: { useWithoutAccount: false } });

    expect(offer()).toBeNull();
    expect(screen.queryByText(t('withoutAccount.notKept'))).toBeNull();
  });

  it('is not offered where the phone could keep nothing, and says so', () => {
    openLanding({ ...on, storeOpens: false });

    expect(offer()).toBeNull();
    expect(screen.getByText(t('withoutAccount.notKept'))).toBeVisible();
  });

  it('says what an account may hold before going on from an upload cut short', async () => {
    openLanding({
      seed: [
        aDeviceProfile(),
        signedInFromThePhone(),
        {
          land() {
            const upload = uploadTo('user-1');
            if (upload) recordUpload({ ...upload, stage: 'sending' });
            useStore.setState({ user: null });
          },
        },
      ],
      buildFlags: { useWithoutAccount: false },
    });
    expect(screen.getByText(t('withoutAccount.uploadWaits'))).toBeVisible();

    await userEvent
      .setup()
      .press(screen.getByText(t('withoutAccount.continue')));

    expect(stage()).toBe('auth');
    const [title, body, buttons = []] =
      jest.mocked(alertService.alert).mock.lastCall ?? [];
    expect([title, body]).toEqual([
      t('withoutAccount.uploadCutTitle'),
      t('withoutAccount.uploadCutBody'),
    ]);

    await act(async () => {
      buttons.find(({ text }) => text === t('labels.continue'))?.onPress?.();
    });
    expect(stage()).toBe('main_app');
    expect(screen.queryByText(t('withoutAccount.uploadWaits'))).toBeNull();
  });

  it('goes straight back to the app for someone using it, switched on or off', async () => {
    openLanding({
      seed: [aDeviceProfile()],
      buildFlags: { useWithoutAccount: false },
    });

    await userEvent
      .setup()
      .press(screen.getByText(t('withoutAccount.continue')));

    expect(alertService.alert).not.toHaveBeenCalled();
    expect(stage()).toBe('main_app');
  });
});
