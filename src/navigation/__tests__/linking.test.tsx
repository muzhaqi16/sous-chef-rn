import { useEffect } from 'react';
import { Linking } from 'react-native';
import { useLinkBuilder } from '@react-navigation/native';
import { act, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { aRecipe } from '#/test-utils/builders/recipe';
import type { Seed } from '#/test-utils/builders/seed';
import {
  barTitle,
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { t } from '#i18n';
import { Navigation } from '../RootNavigator';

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
const openFrom = async (url?: string, seed: readonly Seed[] = []) => {
  const handedOver = Promise.resolve(url);
  jest.mocked(Linking.getInitialURL).mockReturnValue(handedOver);
  renderOnDevice(<Navigation />, {
    seed: [anAccount({ id: 'user-1' }), aHome({ id: 'home-1' }), ...seed],
    link: new EdgeServer().link,
    ownNavigation: true,
  });
  await act(() => handedOver);
};

describe('the links the app answers', () => {
  it('opens the homes screen from its link', async () => {
    await openFrom('souschef://home-management');

    expect(barTitle()).toBe(t('homeManagement.title'));
  });

  it('opens code entry from a join link that names no code', async () => {
    await openFrom('souschef://join-home');

    expect(screen.getByText(t('joinHome.enterCodeTitle'))).toBeVisible();
  });

  it('opens the recipe an emailed link names', async () => {
    await openFrom('https://app.souschef.dev/recipes/recipe-1', [
      aRecipe({ id: 'recipe-1', name: 'Lemon Pasta' }),
    ]);

    expect(screen.getByText('Lemon Pasta')).toBeVisible();
  });

  it.each([
    'souschef://receipts',
    'souschef://recipe-detail',
    'souschef://debug-info',
  ])('opens no screen whose registration names no link, for %s', async url => {
    await openFrom(url);

    expect(screen.getByText(t('notFound.message'))).toBeVisible();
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
