import React from 'react';
import { AccessibilityInfo } from 'react-native';
import {
  act,
  isHiddenFromAccessibility,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { Text } from '#components/atoms/Text';
import { appConfig } from '#config/appConfig';
import { markClientUpgradeRequired } from '#store/networkAccessors';
import { UpdateRequiredGate } from '../UpdateRequiredGate';
import { hardwareBack } from '#/test-utils/hardwareBack';

const mockOpenWebUrl = jest.fn<Promise<boolean>, [string]>();
/** Each native Modal presented, as React Native's host would present it. */
const mockModalPresented = jest.fn<void, []>();

jest.mock('react-native/Libraries/Modal/Modal', () => ({
  __esModule: true,
  default: ({
    visible,
    children,
  }: {
    visible?: boolean;
    children?: React.ReactNode;
  }) => {
    if (visible === false) return null;
    mockModalPresented();
    return children;
  },
}));

jest.mock('#native/externalUrl', () => ({
  openWebUrl: (url: string) => mockOpenWebUrl(url),
}));

const { isWebUrl } = jest.requireActual<typeof import('#native/externalUrl')>(
  '#native/externalUrl',
);

/** The dialog's title, as a screen reader announces it. */
const updateRequired = () =>
  screen.queryByRole('header', { name: 'Update Required' });

const renderGate = () =>
  render(
    <UpdateRequiredGate>
      <Text>Pantry</Text>
    </UpdateRequiredGate>,
  );

describe('UpdateRequiredGate', () => {
  beforeEach(() => {
    mockOpenWebUrl.mockReset().mockResolvedValue(true);
    mockModalPresented.mockClear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shows the app alone while the server accepts this build', () => {
    renderGate();

    expect(updateRequired()).toBeNull();
    expect(screen.getByText('Pantry')).toBeVisible();
    expect(isHiddenFromAccessibility(screen.getByText('Pantry'))).toBe(false);
  });

  it('asks for the update once the server refuses this build', () => {
    markClientUpgradeRequired();

    renderGate();

    expect(updateRequired()).toBeVisible();
    expect(
      screen.getByText(/can no longer connect to the server/),
    ).toBeVisible();
  });

  // iOS refuses a native Modal while a screen or alert is presented, and RN
  // never asks again, so the blocker must not be one.
  it('draws over the app in the tree, never in a native Modal', () => {
    markClientUpgradeRequired();

    renderGate();

    expect(updateRequired()).toBeVisible();
    expect(mockModalPresented).not.toHaveBeenCalled();
  });

  it('hides the app it covers from screen readers and focuses the dialog', () => {
    const focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent');
    markClientUpgradeRequired();

    renderGate();

    expect(
      isHiddenFromAccessibility(
        screen.getByText('Pantry', { includeHiddenElements: true }),
      ),
    ).toBe(true);
    expect(focus).toHaveBeenCalledWith(expect.anything(), 'focus');
  });

  it('keeps Android back from reaching the app under it', () => {
    const back = hardwareBack();
    markClientUpgradeRequired();

    renderGate();

    expect(back.press()).toBe(true);
    expect(updateRequired()).toBeVisible();
  });

  it("opens this platform's store listing and stays up", async () => {
    markClientUpgradeRequired();
    const user = userEvent.setup();
    renderGate();

    await user.press(screen.getByRole('button', { name: 'Update' }));

    // The jest preset's platform is iOS.
    expect(mockOpenWebUrl).toHaveBeenCalledWith(
      appConfig.identity.storeListings.ios,
    );
    expect(updateRequired()).toBeVisible();
    expect(screen.queryByText(/The store didn't open/)).toBeNull();
  });

  // The dialog cannot be closed, so a tap that does nothing would trap the user.
  it('says so when the store does not open', async () => {
    markClientUpgradeRequired();
    mockOpenWebUrl.mockResolvedValue(false);
    const user = userEvent.setup();
    renderGate();

    await user.press(screen.getByRole('button', { name: 'Update' }));

    await act(async () => {
      await mockOpenWebUrl.mock.results.at(-1)?.value;
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      /The store didn't open/,
    );
  });

  // `openWebUrl` refuses anything but http(s), so an `itms-apps:` or `market:`
  // listing would leave the button doing nothing.
  it('lists every store as a web page', () => {
    const { ios, android } = appConfig.identity.storeListings;

    expect(isWebUrl(ios)).toBe(true);
    expect(isWebUrl(android)).toBe(true);
  });
});
