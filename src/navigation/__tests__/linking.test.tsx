import { useEffect } from 'react';
import { Linking } from 'react-native';
import { useLinkBuilder } from '@react-navigation/native';
import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { navigationRef } from '#services/NavigationService';
import { Navigation } from '../RootNavigator';

// The app's own container and linking; its navigators read a real safe-area
// context.
jest.unmock('@react-navigation/native');
jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);

let mockBuildAction: ((href: string) => object) | undefined;

/** Stands in for the tabs, and resolves a link as the running app does. */
function MockTabs() {
  const { buildAction } = useLinkBuilder();
  useEffect(() => {
    mockBuildAction = buildAction;
  });
  return null;
}

// What a link opens sits above the tabs.
jest.mock('../stacks/HomeTabs', () => ({ HomeTabs: MockTabs }));

/** Opens the app signed in, from `url` as the OS hands it over. */
const openFrom = async (url?: string) => {
  const handedOver = Promise.resolve(url);
  jest.mocked(Linking.getInitialURL).mockReturnValue(handedOver);
  renderOnDevice(<Navigation />, {
    seed: [anAccount({ id: 'user-1' }), aHome({ id: 'home-1' })],
    link: new EdgeServer().link,
  });
  await act(() => handedOver);
};

const opened = () => {
  const route = navigationRef.getCurrentRoute();
  return { name: route?.name, params: route?.params };
};

describe('the links the app answers', () => {
  it('opens the homes screen on the home a link names', async () => {
    await openFrom('souschef://home-management/home-1');

    expect(opened()).toEqual({
      name: 'HomeManagement',
      params: { selectedHomeId: 'home-1' },
    });
  });

  it('opens the homes screen from a link that names no home', async () => {
    await openFrom('souschef://home-management');

    expect(opened().name).toBe('HomeManagement');
  });

  it('opens the recipe an emailed link names', async () => {
    await openFrom('https://app.souschef.dev/recipes/recipe-1');

    expect(opened()).toEqual({
      name: 'RecipeDetail',
      params: { recipeId: 'recipe-1' },
    });
  });

  it.each([
    'souschef://receipts',
    'souschef://recipe-detail',
    'souschef://debug-info',
  ])('opens no screen whose registration names no link, for %s', async url => {
    await openFrom(url);

    expect(opened().name).toBe('NotFound');
  });

  // These screens load on demand, and a dynamic `import()` cannot run under
  // Jest, so the link is read as the action the running app takes on it.
  it.each([
    ['souschef://upload-photo', 'ProfilePhotoUpload'],
    ['souschef://crop-image', 'ImageCrop'],
    ['https://app.souschef.dev/delete-account', 'DeleteAccount'],
  ])('navigates %s to %s', async (url, name) => {
    await openFrom();

    expect(mockBuildAction?.(url)).toMatchObject({
      type: 'NAVIGATE',
      payload: { name },
    });
  });
});
