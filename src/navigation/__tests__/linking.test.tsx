import { Linking } from 'react-native';
import { act, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { aRecipe } from '#/test-utils/builders/recipe';
import type { Seed } from '#/test-utils/builders/seed';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { t, translateIn } from '#i18n';
import { Telemetry } from '#services/telemetry';
import { Navigation } from '../RootNavigator';

const tHome = translateIn('home');

/** Opens the app signed in, from `url` as the OS hands it over. */
const openFrom = async (url?: string, seed: readonly Seed[] = []) => {
  const handedOver = Promise.resolve(url);
  jest.mocked(Linking.getInitialURL).mockReturnValue(handedOver);
  renderOnDevice(<Navigation />, {
    seed: [
      anAccount({ id: 'user-1' }),
      aHome({ id: 'home-1', name: 'Cabin' }),
      ...seed,
    ],
    link: new EdgeServer().link,
    ownNavigation: true,
  });
  await act(() => handedOver);
};

describe('the links the app answers', () => {
  it('opens the homes screen from its link', async () => {
    await openFrom('souschef://home-management');

    expect(screen.getByRole('button', { name: /^Cabin, / })).toBeVisible();
  });

  it('opens code entry from a join link that names no code', async () => {
    await openFrom('souschef://join-home');

    expect(screen.getByText(tHome('joinHome.enterCodeTitle'))).toBeVisible();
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
  // Jest, so the link is read by the screen the app reports it opened.
  it.each([
    ['souschef://upload-photo', 'ProfilePhotoUpload'],
    ['souschef://crop-image', 'ImageCrop'],
    ['https://app.souschef.dev/delete-account', 'DeleteAccount'],
  ])('navigates %s to %s', async (url, name) => {
    await openFrom(url);

    expect(jest.mocked(Telemetry.trackScreen)).toHaveBeenLastCalledWith(name);
  });
});
