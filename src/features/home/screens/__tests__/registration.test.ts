jest.mock('@react-navigation/native-stack', () => ({
  createNativeStackScreen: <T>(config: T): T => config,
}));

import { expectDeclaresLinkingIntent } from '#/test-utils/screenRegistration';
import { homeManagementScreens } from '../registration';

describe('homeManagementScreens', () => {
  it('registers every home management screen', () => {
    expect(Object.keys(homeManagementScreens).sort()).toEqual([
      'HomeDetail',
      'HomeDietaryNeeds',
      'HomeManagement',
    ]);
  });

  it('keeps the HomeManagement deep-link path', () => {
    expect(homeManagementScreens.HomeManagement.linking).toBe(
      'home-management/:selectedHomeId?',
    );
  });

  it('every screen declares an explicit linking intent', () => {
    expectDeclaresLinkingIntent(homeManagementScreens);
  });
});
