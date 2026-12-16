import { screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderScreenOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { onboardingScreens } from '../registration';

describe("onboarding's stores step", () => {
  it("opens the catalog's store picker, adding several stores in one visit", () => {
    const server = new EdgeServer().answers(MyFeatureFlagsDocument, {
      me: { id: 'user-1', featureFlags: [] },
    });
    // The picker opens through onboarding's own registration.
    renderScreenOnDevice(
      onboardingScreens.OnboardingStores,
      { name: 'OnboardingStores', params: { homeId: 'home-1' } },
      {
        seed: [anAccount({ id: 'user-1' }), aHome({ id: 'home-1' })],
        link: server.link,
      },
    );

    expect(screen.getByTestId(catalogTestIDs.storePickerScreen)).toBeVisible();
    // Only a picker adding several stores ends its visit with Done.
    expect(screen.getByTestId(catalogTestIDs.storePickerDone)).toBeVisible();
  });
});
