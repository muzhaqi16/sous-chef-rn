import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { kitTestIDs } from '#components/testIDs';
import { navigationRef } from '#services/NavigationService';
import {
  JoinHomeByCodeDocument,
  ShareLinkPreviewDocument,
} from '#operations/home/home.generated';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import {
  EdgeServer,
  renderScreenOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { JoinHomeByCodeScreen } from '../JoinHomeByCodeScreen';

const t = translateIn('home');

const routeTo = (joinCode?: string, list?: string) => ({
  name: 'JoinHomeByCode' as const,
  params: joinCode ? { joinCode, ...(list ? { list } : {}) } : {},
});

/** The app's tabs, beneath the join screen, opened on `tab` once it leaves. */
const tabsOn = (tab: 'Pantry' | 'ShoppingList') =>
  screen.getByText(standInText('Home', { screen: tab }), {
    includeHiddenElements: true,
  });

/**
 * A server that previews the home each code names, home-1 to someone new to it
 * unless `isAlreadyMember`; null names nothing.
 */
const previewing = (
  homes: Record<string, string | null>,
  isAlreadyMember = false,
) =>
  new EdgeServer().answersFrom(ShareLinkPreviewDocument, ({ code }) => {
    const name = typeof code === 'string' ? homes[code] : undefined;
    return {
      shareLinkPreview: name
        ? {
            targetType: 'HOME_JOIN',
            name,
            memberCount: 2,
            homeId: 'home-1',
            isAlreadyMember,
          }
        : null,
    };
  });

/** Signed in, unless `seed` says otherwise, on the screen `route` opens. */
const open = (
  server: EdgeServer,
  route = routeTo('ABC123'),
  seed: readonly Seed[] = [anAccount({ id: 'user-1' })],
) =>
  renderScreenOnDevice(JoinHomeByCodeScreen, route, {
    from: { name: 'Home' },
    screens: { Auth: standIn },
    seed,
    link: server.link,
  });

/** The server's answer to joining home-1, opening `landing` if a list was named. */
const joining = (server: EdgeServer, landing: string | null = null) =>
  server.answers(JoinHomeByCodeDocument, {
    joinHomeByCode: {
      __typename: 'JoinHomeByCodePayload',
      membership: { id: 'membership-1', home: { id: 'home-1' } },
      landingShoppingList: landing ? { id: landing } : null,
    },
  });

beforeEach(() => jest.clearAllMocks());

it('keeps the code, with its link’s list, for after sign-in, and asks for it', async () => {
  open(new EdgeServer(), routeTo('ABC123', 'list-7'), []);

  expect(screen.getByText(standInText('Auth'))).toBeVisible();
  expect(useStore.getState().pendingDeepLinkAction).toMatchObject({
    type: 'join_home',
    code: 'ABC123',
    landingListId: 'list-7',
  });
});

describe('a code a link carries', () => {
  it('previews the home it names', async () => {
    const server = previewing({ ABC123: 'Family Home' });
    open(server);
    await server.answered(ShareLinkPreviewDocument);

    expect(screen.getByText('Family Home')).toBeOnTheScreen();
    expect(screen.getByText('2 members')).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: t('labels.joinHome') }),
    ).toBeOnTheScreen();
  });

  // A second join link opened while the screen shows lands as new params on
  // the same screen; the preview follows it, not the first code.
  it('previews the home a second link names', async () => {
    const server = previewing({ ABC123: 'Family Home', XYZ789: 'Beach House' });
    open(server);
    await server.answered(ShareLinkPreviewDocument);
    expect(screen.getByText('Family Home')).toBeOnTheScreen();

    act(() => {
      navigationRef.navigate('JoinHomeByCode', { joinCode: 'XYZ789' });
    });
    await server.answered(ShareLinkPreviewDocument, 2);

    expect(screen.getByText('Beach House')).toBeOnTheScreen();
    expect(screen.queryByText('Family Home')).toBeNull();
  });

  it('says the home is not found when the code names none, and opens entry on it', async () => {
    const server = previewing({});
    open(server, routeTo('BADCODE'));
    await server.answered(ShareLinkPreviewDocument);

    expect(screen.getByText('Home not found')).toBeOnTheScreen();

    await userEvent
      .setup()
      .press(screen.getByText(t('joinHome.tryDifferentCode')));

    expect(screen.getByDisplayValue('BADCODE')).toBeOnTheScreen();
  });

  it('offers a retry when the preview cannot be read, never "not found"', async () => {
    const server = previewing({ ABC123: 'Family Home' }).fails(
      ShareLinkPreviewDocument,
      new Error('network down'),
      { times: 1 },
    );
    open(server);
    await server.answered(ShareLinkPreviewDocument);

    expect(screen.getByTestId(kitTestIDs.stateError)).toBeOnTheScreen();
    expect(screen.queryByText('Home not found')).toBeNull();

    await userEvent.setup().press(screen.getByText(t('labels.tryAgain')));
    await server.answered(ShareLinkPreviewDocument, 2);

    expect(screen.getByText('Family Home')).toBeOnTheScreen();
  });
});

describe('joining', () => {
  beforeEach(() => useStore.setState({ selectedShoppingListId: null }));

  /**
   * In home-0, held and selected, opens `route`'s preview and presses Join
   * Home; the joined home-1 is held too if `held`.
   */
  const join = async (
    server: EdgeServer,
    route = routeTo('ABC123'),
    held = true,
  ) => {
    open(server, route, [
      anAccount({ id: 'user-1' }),
      ...(held ? [aHome({ id: 'home-1', name: 'Family Home' })] : []),
      aHome({ id: 'home-0', name: 'Our Place' }),
    ]);
    await server.answered(ShareLinkPreviewDocument);
    await userEvent
      .setup()
      .press(screen.getByRole('button', { name: t('labels.joinHome') }));
    await server.answered(JoinHomeByCodeDocument);
  };

  it('selects the joined home and opens its pantry', async () => {
    const server = joining(previewing({ ABC123: 'Family Home' }));

    await join(server);

    expect(server.requestsFor(JoinHomeByCodeDocument)).toEqual([
      { input: { joinCode: 'ABC123' } },
    ]);
    expect(useStore.getState().selectedHomeId).toBe('home-1');
    expect(tabsOn('Pantry')).toBeVisible();
    expect(toastService.success).toHaveBeenCalledWith('Joined "Family Home"');
  });

  it('opens the list a household list’s join link names', async () => {
    const server = joining(previewing({ ABC123: 'Family Home' }), 'list-7');

    await join(server, routeTo('ABC123', 'list-7'));

    expect(server.requestsFor(JoinHomeByCodeDocument)).toEqual([
      { input: { joinCode: 'ABC123', landingShoppingListId: 'list-7' } },
    ]);
    expect(useStore.getState().selectedShoppingListId).toBe('list-7');
    expect(tabsOn('ShoppingList')).toBeVisible();
  });

  // The default-home guard swaps out a selected home the device does not
  // hold, so a joined home is selected only once its row is held.
  it('keeps the current home when the joined home is not read in', async () => {
    const server = joining(previewing({ ABC123: 'Family Home' }));

    await join(server, routeTo('ABC123'), false);

    expect(tabsOn('Pantry')).toBeVisible();
    expect(useStore.getState().selectedHomeId).toBe('home-0');
  });
});

describe('a code for a home the person is in', () => {
  beforeEach(() => useStore.setState({ selectedShoppingListId: null }));

  it.each([
    ['its pantry', undefined, 'Pantry' as const, null],
    ['the list the link names', 'list-7', 'ShoppingList' as const, 'list-7'],
  ])('opens %s, and joins nothing', async (_, list, tab, selected) => {
    const server = previewing({ ABC123: 'Family Home' }, true);
    open(server, routeTo('ABC123', list), [
      anAccount({ id: 'user-1' }),
      aHome({ id: 'home-1', name: 'Family Home' }),
      aHome({ id: 'home-0', name: 'Our Place' }),
      aShoppingList({ id: 'list-7', name: 'Weekly' }),
    ]);
    await server.answered(ShareLinkPreviewDocument);
    expect(screen.getByText(t('joinHome.alreadyIn'))).toBeOnTheScreen();

    await userEvent.setup().press(screen.getByText(t('joinHome.openHome')));
    await act(async () => undefined);

    expect(tabsOn(tab)).toBeVisible();
    expect(useStore.getState().selectedHomeId).toBe('home-1');
    expect(useStore.getState().selectedShoppingListId).toBe(selected);
    expect(server.requestsFor(JoinHomeByCodeDocument)).toEqual([]);
  });
});

describe('typing a code', () => {
  it('asks for a code on the field when Find is pressed without one', async () => {
    open(new EdgeServer(), routeTo());

    await userEvent.setup().press(screen.getByText(t('joinHome.findHome')));

    expect(
      screen.getByText(t('labels.pleaseEnterAJoinCode')),
    ).toBeOnTheScreen();
    expect(toastService.error).not.toHaveBeenCalled();
  });

  it('previews the code typed, in the capitals it was issued in', async () => {
    const server = previewing({ XYZ789: 'Beach House' });
    open(server, routeTo());

    fireEvent.changeText(
      screen.getByPlaceholderText(t('labels.enterJoinCode')),
      '  xyz789 ',
    );
    await userEvent.setup().press(screen.getByText(t('joinHome.findHome')));
    await server.answered(ShareLinkPreviewDocument);

    expect(server.requestsFor(ShareLinkPreviewDocument)).toEqual([
      { code: 'XYZ789' },
    ]);
    expect(screen.getByText('Beach House')).toBeOnTheScreen();
  });
});
