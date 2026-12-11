import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { getWebAppUrl } from '#utils/environment';
import { LandingAuthScreen } from '../LandingAuthScreen';

jest.mock('#hooks/navigation/useAppNavigation');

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
    render(<LandingAuthScreen />);

    expect(screen.getByTestId('landing-auth-screen')).toBeTruthy();
    expect(screen.getByText('End Waste, Save Time & Money')).toBeTruthy();
    expect(
      screen.getByText(
        "Know what you have, plan what's next, and shop smarter every time.",
      ),
    ).toBeTruthy();
  });

  it('leads with creating an account, and signs in beneath it', async () => {
    const user = userEvent.setup();
    render(<LandingAuthScreen />);

    await user.press(screen.getByText('Create account'));
    expect(useAppNavigation().toSignUp).toHaveBeenCalledTimes(1);

    await user.press(screen.getByText('I have an account'));
    expect(useAppNavigation().toLogin).toHaveBeenCalledTimes(1);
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
    render(<LandingAuthScreen />);

    await user.press(screen.getByRole('link', { name }));

    expect(openURL).toHaveBeenCalledTimes(1);
    expect(openURL).toHaveBeenCalledWith(url);
    openURL.mockRestore();
  });
});
