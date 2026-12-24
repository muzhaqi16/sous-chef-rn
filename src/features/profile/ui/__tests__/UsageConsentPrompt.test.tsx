import React from 'react';
import { AccessibilityInfo, Linking } from 'react-native';
import {
  isHiddenFromAccessibility,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { hardwareBack } from '#/test-utils/hardwareBack';
import { Text } from '#components/atoms/Text';
import { profileTestIDs } from '#features/profile/testIDs';
import { translateIn } from '#i18n';
import { useStore } from '#store';
import { UsageConsentPrompt } from '../UsageConsentPrompt';

const t = translateIn('profile');

/** The app, on a device that needs an opt-in and has no answer unless said. */
const openApp = (
  device: { userConsent?: boolean | null; usageOptInRequired?: boolean } = {},
) => {
  useStore.setState({
    isHydrated: true,
    userConsent: null,
    usageOptInRequired: true,
    ...device,
  });
  return render(
    <UsageConsentPrompt>
      <Text>Landing</Text>
    </UsageConsentPrompt>,
  );
};

/** The prompt's title, as a screen reader announces it. */
const prompt = () =>
  screen.queryByRole('header', { name: t('usageConsent.title') });

const answer = () => useStore.getState().userConsent;

describe('UsageConsentPrompt', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('asks over the app where an opt-in is needed and none was given', () => {
    const focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent');
    openApp();

    expect(prompt()).toBeVisible();
    expect(screen.getByText(t('usageConsent.message'))).toBeVisible();
    expect(screen.getByText(t('usageConsent.changeLater'))).toBeVisible();
    expect(
      isHiddenFromAccessibility(
        screen.getByText('Landing', { includeHiddenElements: true }),
      ),
    ).toBe(true);
    expect(focus).toHaveBeenCalledWith(expect.anything(), 'focus');
  });

  it.each([
    ['needs no opt-in', { usageOptInRequired: false }],
    ['was told yes', { userConsent: true }],
    ['was told no', { userConsent: false }],
  ])('leaves the app alone on a device that %s', (_case, device) => {
    openApp(device);

    expect(prompt()).toBeNull();
    expect(screen.getByText('Landing')).toBeVisible();
  });

  it.each([
    [profileTestIDs.usageConsentAllow, true],
    [profileTestIDs.usageConsentDontAllow, false],
  ])('stores the answer of %s, and is gone', async (button, stored) => {
    openApp();

    await userEvent.setup().press(screen.getByTestId(button));

    expect(answer()).toBe(stored);
    expect(prompt()).toBeNull();
    expect(screen.getByText('Landing')).toBeVisible();
  });

  it('stays through Android back, which is no answer', () => {
    const back = hardwareBack();
    openApp();

    expect(back.press()).toBe(true);

    expect(prompt()).toBeVisible();
    expect(answer()).toBeNull();
  });

  it('gives both answers the same weight', () => {
    openApp();
    const look = (testID: string) => screen.getByTestId(testID).props.style;

    expect(look(profileTestIDs.usageConsentAllow)).toEqual(
      look(profileTestIDs.usageConsentDontAllow),
    );
  });

  it('opens the privacy policy, and waits for the answer', async () => {
    const opened = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    openApp();

    await userEvent
      .setup()
      .press(screen.getByTestId(profileTestIDs.usageConsentPrivacyLink));

    expect(opened).toHaveBeenCalledWith(
      expect.stringContaining('/privacy-policy/'),
    );
    expect(prompt()).toBeVisible();
  });
});
