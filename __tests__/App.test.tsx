/**
 * The app's shell: the splash until the core is ready, then the navigation
 * inside the app's providers, over the client the app started with. Detox
 * drives the rest.
 */

import React from 'react';
import { Linking } from 'react-native';
import {
  act,
  isHiddenFromAccessibility,
  screen,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderOnDevice,
  settled,
} from '#/test-utils/builders/renderOnDevice';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { t, translateIn } from '#i18n';
import NavigationService from '#services/NavigationService';
import { useStore } from '../src/store';
import { markClientUpgradeRequired } from '../src/store/networkAccessors';
import { kitTestIDs } from '../src/components/testIDs';
import App from '../App';

const tPantry = translateIn('pantry');
const tProfile = translateIn('profile');

/** The core is ready: device storage has hydrated. */
const ready = () => {
  act(() => {
    useStore.setState({ isHydrated: true });
  });
};

beforeEach(() => {
  useStore.setState({
    isHydrated: false,
    userConsent: null,
    usageOptInRequired: false,
    clientUpgradeRequired: false,
  });
});

describe('the app', () => {
  it('shows the splash until the core is ready', () => {
    renderOnDevice(<App />, { realLinks: true, ownNavigation: true });

    expect(screen.getByTestId(kitTestIDs.splashScreen)).toBeVisible();
  });

  // A pantry item's form names its brand field, which the app supplies.
  it('opens the navigation once ready, with the named form fields supplied', async () => {
    renderOnDevice(<App />, {
      seed: [
        anAccount(),
        aHome({ id: 'home-1' }),
        aPantry({
          id: 'pantry-1',
          selected: true,
          items: [
            aPantryItem({
              id: 'item-1',
              name: 'Flour',
              quantity: 5,
              unit: { symbol: 'kg', type: 'WEIGHT' },
            }),
          ],
        }),
      ],
      link: new EdgeServer().link,
      realLinks: true,
      ownNavigation: true,
    });

    const handedOver = Promise.resolve(null);
    jest.mocked(Linking.getInitialURL).mockReturnValue(handedOver);
    ready();
    // The navigation opens once the OS has handed over the link it opened from.
    await act(() => handedOver);
    act(() => {
      NavigationService.navigate('PantryItem', { itemId: 'item-1' });
    });
    await settled();

    expect(screen.queryByTestId(kitTestIDs.splashScreen)).not.toBeOnTheScreen();
    expect(
      screen.getByPlaceholderText(tPantry('itemForm.placeholderBrand')),
    ).toBeVisible();
  });

  // Signed out, as a fresh install opens.
  it('asks about usage data where an opt-in is needed, behind a required update', async () => {
    useStore.setState({ usageOptInRequired: true });
    renderOnDevice(<App />, { realLinks: true, ownNavigation: true });
    ready();
    await settled();

    const question = () =>
      screen.getByText(tProfile('usageConsent.title'), {
        includeHiddenElements: true,
      });
    expect(isHiddenFromAccessibility(question())).toBe(false);

    act(() => markClientUpgradeRequired());

    expect(screen.getByText(t('appUpdate.title'))).toBeVisible();
    expect(isHiddenFromAccessibility(question())).toBe(true);
  });

  it('reads over the client the app started with', async () => {
    const server = new EdgeServer();
    renderOnDevice(<App />, {
      seed: [anAccount()],
      link: server.link,
      realLinks: true,
      ownNavigation: true,
    });

    ready();
    await server.receives(MyFeatureFlagsDocument);

    expect(server.requestsFor(MyFeatureFlagsDocument)).toHaveLength(1);
  });
});
