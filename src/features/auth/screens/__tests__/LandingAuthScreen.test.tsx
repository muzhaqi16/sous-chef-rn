import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import { Linking } from 'react-native';
import {
  renderOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { getWebAppUrl } from '#utils/environment';
import { LandingAuthScreen } from '../LandingAuthScreen';

/** The landing screen, the auth screens it opens a stand-in. */
const openLanding = () =>
  renderOnDevice(<LandingAuthScreen />, { screens: { Auth: standIn } });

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
