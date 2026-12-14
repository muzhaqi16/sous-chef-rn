import React from 'react';
import { createStaticNavigation } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { onboardingScreens } from '../registration';

// The picker is opened through onboarding's own registration, in a real stack.
jest.unmock('@react-navigation/native');
jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);

const Navigation = createStaticNavigation(
  createNativeStackNavigator({
    screens: { OnboardingStores: onboardingScreens.OnboardingStores },
  }),
);

describe("onboarding's stores step", () => {
  it("opens the catalog's store picker, adding several stores in one visit", async () => {
    const server = new EdgeServer().answers(MyFeatureFlagsDocument, {
      me: { id: 'user-1', featureFlags: [] },
    });
    renderOnDevice(
      <Navigation
        initialState={{
          routes: [{ name: 'OnboardingStores', params: { homeId: 'home-1' } }],
        }}
      />,
      {
        seed: [anAccount({ id: 'user-1' }), aHome({ id: 'home-1' })],
        link: server.link,
      },
    );
    // The container mounts its navigator a promise turn after its first render.
    await act(() => Promise.resolve());

    expect(
      screen.getByTestId(catalogTestIDs.storePickerScreen),
    ).toBeOnTheScreen();
    // Only a picker adding several stores ends its visit with Done.
    expect(
      screen.getByTestId(catalogTestIDs.storePickerDone),
    ).toBeOnTheScreen();
  });
});
