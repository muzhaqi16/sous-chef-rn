'use no memo';

import { memoryIntents } from '#/test-utils/memoryPlatform';
import React from 'react';
import { fireEvent, userEvent } from '@testing-library/react-native';
import {
  MembershipRole,
  MembershipStatus,
  ShareLinkTargetType,
} from '#graphql/generated/schemaTypes';
import type { MockFor } from '#/test-utils/apolloMockProvider';
import {
  renderWithApollo,
  seedCache,
  seedQuery,
} from '#/test-utils/apolloMockProvider';
import { makeCache } from '#apollo/cache';
import { kitTestIDs } from '#components/testIDs';
import { t } from '#i18n';
import { drainTimers } from '#/test-utils/drainTimers';
import { operationLog } from '#/test-utils/operationLog';
import {
  GetHomesDocument,
  JoinHomeByCodeDocument,
  ResolveShareLinkDocument,
} from '#operations/home/home.generated';
import { JoinHomeByCodeScreen } from '../JoinHomeByCodeScreen';

const mockGoBack = jest.fn();
// The verification gate is exercised in its own suite; here it always allows
// the action so these tests stay focused on their own behaviour.
jest.mock('#hooks/auth/useEmailVerification', () => ({
  useVerifiedEmailGate: () => ({
    requireVerifiedEmail: () => true,
    hasUnverifiedEmail: false,
  }),
  useEmailVerificationActions: () => ({
    skipVerification: jest.fn(),
    resumeVerification: jest.fn(),
  }),
}));

const mockToPantryMain = jest.fn();
const mockToShoppingListMain = jest.fn();
jest.mock('#hooks/navigation/useAppNavigation', () => ({
  useAppNavigation: jest.fn(() => ({
    goBack: mockGoBack,
    toPantryMain: mockToPantryMain,
    toShoppingListMain: mockToShoppingListMain,
  })),
}));
// The sign-in redirect is the core link gate's, so it goes through the intents.
const mockToAuth = jest.spyOn(memoryIntents(), 'toAuth');

const mockUseIsLoggedOut = jest.fn(() => false);
jest.mock('#hooks/auth/useIsLoggedOut', () => ({
  useIsLoggedOut: () => mockUseIsLoggedOut(),
}));

const mockSetSelectedHomeId = jest.fn();
const mockSetSelectedShoppingListId = jest.fn();
const mockSetPendingDeepLinkAction = jest.fn();
jest.mock('#store', () => ({
  useStore: {
    getState: () => ({
      setSelectedHomeId: mockSetSelectedHomeId,
      setSelectedShoppingListId: mockSetSelectedShoppingListId,
      setPendingDeepLinkAction: mockSetPendingDeepLinkAction,
    }),
    // HapticService.initialize subscribes to hapticFeedbackEnabled on first
    // trigger; provide a no-op so the join→navigate→haptic path doesn't depend
    // on cross-test init order.
    subscribe: () => () => {},
  },
}));

jest.mock('#components/organisms/Header', () => ({
  Header: () => null,
}));

// The real one reads `#store`, mocked above.
jest.mock('#hooks/app/useIsApiUnavailable', () => ({
  useIsApiUnavailable: () => false,
}));

// `route` prop shape for a static screen.
const makeRoute = (joinCode?: string, list?: string) => ({
  key: 'JoinHomeByCode-1',
  name: 'JoinHomeByCode' as const,
  params: joinCode ? { joinCode, ...(list ? { list } : {}) } : {},
});

/** The code's preview through `resolveShareLink`; null when it names nothing. */
function buildPreviewMock(
  code: string,
  home: { id?: string; name?: string; members?: number } | null,
): MockFor<typeof ResolveShareLinkDocument> {
  return {
    request: { query: ResolveShareLinkDocument, variables: { code } },
    result: {
      data: {
        resolveShareLink: home
          ? {
              targetType: ShareLinkTargetType.HomeJoin,
              homeId: home.id ?? 'home-1',
              name: home.name ?? 'Family Home',
              memberCount: home.members ?? 2,
            }
          : null,
      },
    },
    maxUsageCount: 10,
  };
}

/**
 * `home: null` is an answer without the home; omitted, the SDL fills one in.
 * `landing` is the list the link named, sent and answered as the landing list.
 */
function buildJoinMock(
  joinCode: string,
  { home, landing }: { home?: null; landing?: string } = {},
): MockFor<typeof JoinHomeByCodeDocument> {
  return {
    request: {
      query: JoinHomeByCodeDocument,
      variables: {
        input: landing
          ? { joinCode, landingShoppingListId: landing }
          : { joinCode },
      },
    },
    result: {
      data: {
        joinHomeByCode: {
          __typename: 'JoinHomeByCodePayload',
          membership: {
            __typename: 'Membership',
            id: 'membership-1',
            homeId: 'home-1',
            userId: 'user-1',
            role: MembershipRole.Member,
            status: MembershipStatus.Active,
            canManageHome: false,
            canViewPantry: true,
            canEditPantry: true,
            canAddItems: true,
            canRemoveItems: true,
            canInviteOthers: false,
            user: {
              __typename: 'User',
              id: 'user-1',
            },
          },
          ...(home === null && { home }),
          landingShoppingList: landing
            ? { __typename: 'ShoppingList', id: landing }
            : null,
        },
      },
    },
    maxUsageCount: 10,
  };
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('JoinHomeByCodeScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseIsLoggedOut.mockReturnValue(false);
  });

  it('queues the code and redirects to auth when logged out', async () => {
    mockUseIsLoggedOut.mockReturnValue(true);
    renderWithApollo(<JoinHomeByCodeScreen route={makeRoute('ABC123')} />, {
      operationMocks: [],
    });
    await drainTimers();
    expect(mockToAuth).toHaveBeenCalled();
    expect(mockSetPendingDeepLinkAction).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'join_home', code: 'ABC123' }),
    );
  });

  it("queues the link's list with its code when logged out", async () => {
    mockUseIsLoggedOut.mockReturnValue(true);
    renderWithApollo(
      <JoinHomeByCodeScreen route={makeRoute('ABC123', 'list-7')} />,
      { operationMocks: [] },
    );
    await drainTimers();
    expect(mockSetPendingDeepLinkAction).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'ABC123', landingListId: 'list-7' }),
    );
  });

  it('renders manual entry when no joinCode is provided', () => {
    const tree = renderWithApollo(
      <JoinHomeByCodeScreen route={makeRoute()} />,
      {
        operationMocks: [],
      },
    );
    expect(tree.getByText('Enter Join Code')).toBeTruthy();
    expect(tree.getByText('Find Home')).toBeTruthy();
  });

  it('shows the home preview for a deep-link code', async () => {
    const tree = renderWithApollo(
      <JoinHomeByCodeScreen route={makeRoute('ABC123')} />,
      {
        operationMocks: [buildPreviewMock('ABC123', { members: 2 })],
      },
    );
    await drainTimers();
    expect(tree.getByText('Family Home')).toBeTruthy();
    expect(tree.getByText('Join Home')).toBeTruthy();
    expect(tree.getByText('2 members')).toBeTruthy();
  });

  // A second join link opened while the screen shows lands as new params on
  // the same screen; the preview must follow it, not the first code.
  it('previews the home a second link names', async () => {
    const tree = renderWithApollo(
      <JoinHomeByCodeScreen route={makeRoute('ABC123')} />,
      {
        operationMocks: [
          buildPreviewMock('ABC123', { name: 'Family Home' }),
          buildPreviewMock('XYZ789', { id: 'home-2', name: 'Beach House' }),
        ],
      },
    );
    await drainTimers();
    expect(tree.getByText('Family Home')).toBeTruthy();

    tree.rerender(<JoinHomeByCodeScreen route={makeRoute('XYZ789')} />);

    await drainTimers();
    expect(tree.getByText('Beach House')).toBeTruthy();
    expect(tree.queryByText('Family Home')).toBeNull();
  });

  it('offers a retry when the preview cannot be read, never "not found"', async () => {
    const tree = renderWithApollo(
      <JoinHomeByCodeScreen route={makeRoute('ABC123')} />,
      {
        operationMocks: [
          {
            request: {
              query: ResolveShareLinkDocument,
              variables: { code: 'ABC123' },
            },
            error: new Error('network down'),
          },
          buildPreviewMock('ABC123', { name: 'Family Home' }),
        ],
      },
    );
    await drainTimers();
    expect(tree.getByTestId(kitTestIDs.stateError)).toBeTruthy();
    expect(tree.queryByText('Home not found')).toBeNull();

    await userEvent.setup().press(tree.getByText(t('labels.tryAgain')));
    await drainTimers();
    expect(tree.getByText('Family Home')).toBeTruthy();
  });

  it('keeps a held preview when the read fails', async () => {
    const cache = makeCache();
    seedQuery(cache, {
      query: ResolveShareLinkDocument,
      variables: { code: 'ABC123' },
      data: {
        resolveShareLink: {
          targetType: ShareLinkTargetType.HomeJoin,
          name: 'Family Home',
        },
      },
    });
    const tree = renderWithApollo(
      <JoinHomeByCodeScreen route={makeRoute('ABC123')} />,
      {
        cache,
        operationMocks: [
          {
            request: {
              query: ResolveShareLinkDocument,
              variables: { code: 'ABC123' },
            },
            error: new Error('network down'),
          },
        ],
      },
    );
    await drainTimers();
    expect(tree.getByText('Family Home')).toBeTruthy();
    expect(tree.queryByTestId(kitTestIDs.stateError)).toBeNull();
  });

  it('shows "Home not found" when the code resolves to null', async () => {
    const tree = renderWithApollo(
      <JoinHomeByCodeScreen route={makeRoute('BADCODE')} />,
      { operationMocks: [buildPreviewMock('BADCODE', null)] },
    );
    await drainTimers();
    expect(tree.getByText('Home not found')).toBeTruthy();
  });

  it('joins the home and navigates to the pantry on confirm', async () => {
    const { toastService } = require('#services/toastService');
    const user = userEvent.setup();
    const tree = renderWithApollo(
      <JoinHomeByCodeScreen route={makeRoute('ABC123')} />,
      {
        operationMocks: [
          buildPreviewMock('ABC123', { members: 2 }),
          buildJoinMock('ABC123'),
        ],
      },
    );
    await drainTimers();
    expect(tree.getByText('Join Home')).toBeTruthy();
    await user.press(tree.getByText('Join Home'));

    await drainTimers();
    expect(mockSetSelectedHomeId).toHaveBeenCalledWith('home-1');
    expect(mockToPantryMain).toHaveBeenCalled();
    expect(toastService.success).toHaveBeenCalledWith('Joined "Family Home"');
  });

  it('opens the list a household list’s join link names', async () => {
    const user = userEvent.setup();
    const tree = renderWithApollo(
      <JoinHomeByCodeScreen route={makeRoute('ABC123', 'list-7')} />,
      {
        operationMocks: [
          buildPreviewMock('ABC123', { members: 2 }),
          buildJoinMock('ABC123', { landing: 'list-7' }),
        ],
      },
    );
    await drainTimers();
    await user.press(tree.getByText('Join Home'));

    await drainTimers();
    expect(mockSetSelectedHomeId).toHaveBeenCalledWith('home-1');
    expect(mockSetSelectedShoppingListId).toHaveBeenCalledWith('list-7');
    expect(mockToShoppingListMain).toHaveBeenCalled();
    expect(mockToPantryMain).not.toHaveBeenCalled();
  });

  // The default-home guard clears a selected home missing from the cached homes
  // list and reselects the account default, so the joined home has to be in
  // that list by the time it is selected — with no screen watching the list.
  // An answer without the home falls back to reading the list.
  it('selects the joined home only once the cached homes list holds it', async () => {
    const user = userEvent.setup();
    const cache = seedCache([]);
    const homesMock: MockFor<typeof GetHomesDocument> = {
      request: { query: GetHomesDocument, variables: () => true },
      result: {
        data: {
          me: {
            __typename: 'User',
            id: 'user-1',
            homesConnection: {
              __typename: 'HomeConnection',
              edges: [
                {
                  __typename: 'HomeEdge',
                  cursor: 'home-1',
                  node: {
                    __typename: 'Home',
                    id: 'home-1',
                    name: 'Family Home',
                  },
                },
              ],
            },
          },
        },
      },
    };
    let cachedHomeIdsAtSelection: string[] | undefined;
    mockSetSelectedHomeId.mockImplementation(() => {
      cachedHomeIdsAtSelection = cache
        .readQuery({ query: GetHomesDocument })
        ?.me?.homesConnection.edges.map(edge => edge.node.id);
    });

    const tree = renderWithApollo(
      <JoinHomeByCodeScreen route={makeRoute('ABC123')} />,
      {
        cache,
        operationMocks: [
          buildPreviewMock('ABC123', { members: 2 }),
          buildJoinMock('ABC123', { home: null }),
          homesMock,
        ],
      },
    );
    await drainTimers();
    expect(tree.getByText('Join Home')).toBeTruthy();
    await user.press(tree.getByText('Join Home'));

    await drainTimers();
    expect(mockSetSelectedHomeId).toHaveBeenCalledWith('home-1');
    expect(mockSetSelectedHomeId).toHaveBeenCalledTimes(1);
    expect(cachedHomeIdsAtSelection).toEqual(['home-1']);
  });

  it('keeps the current home when the joined home cannot be loaded', async () => {
    const user = userEvent.setup();
    const failingHomes: MockFor<typeof GetHomesDocument> = {
      request: { query: GetHomesDocument, variables: () => true },
      error: new Error('network down'),
    };
    const tree = renderWithApollo(
      <JoinHomeByCodeScreen route={makeRoute('ABC123')} />,
      {
        operationMocks: [
          buildPreviewMock('ABC123', { members: 2 }),
          buildJoinMock('ABC123', { home: null }),
          failingHomes,
        ],
      },
    );
    await drainTimers();
    expect(tree.getByText('Join Home')).toBeTruthy();
    await user.press(tree.getByText('Join Home'));

    await drainTimers();
    expect(mockToPantryMain).toHaveBeenCalled();
    expect(mockSetSelectedHomeId).not.toHaveBeenCalled();
  });
});

describe('typing a code', () => {
  beforeEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
    mockUseIsLoggedOut.mockReturnValue(false);
  });

  it('asks for a code on the field when Find is pressed without one', async () => {
    const { toastService } = require('#services/toastService');
    const tree = renderWithApollo(
      <JoinHomeByCodeScreen route={makeRoute()} />,
      { operationMocks: [] },
    );

    await userEvent.setup().press(tree.getByText(t('joinHome.findHome')));

    expect(tree.getByText(t('labels.pleaseEnterAJoinCode'))).toBeTruthy();
    expect(toastService.error).not.toHaveBeenCalled();
    expect(tree.getByText(t('joinHome.enterCodeTitle'))).toBeTruthy();
  });

  it('previews the code typed, trimmed', async () => {
    const log = operationLog();
    const tree = renderWithApollo(
      <JoinHomeByCodeScreen route={makeRoute()} />,
      {
        operationMocks: [buildPreviewMock('XYZ789', { name: 'Beach House' })],
        links: [log.link],
      },
    );

    fireEvent.changeText(
      tree.getByPlaceholderText(t('labels.enterJoinCode')),
      '  XYZ789 ',
    );
    await userEvent.setup().press(tree.getByText(t('joinHome.findHome')));
    await log.landed(ResolveShareLinkDocument);

    expect(tree.getByText('Beach House')).toBeTruthy();
  });

  it('opens entry on the code last tried, to correct it', async () => {
    const log = operationLog();
    const tree = renderWithApollo(
      <JoinHomeByCodeScreen route={makeRoute('BADCODE')} />,
      {
        operationMocks: [buildPreviewMock('BADCODE', null)],
        links: [log.link],
      },
    );
    await log.landed(ResolveShareLinkDocument);

    await userEvent
      .setup()
      .press(tree.getByText(t('joinHome.tryDifferentCode')));

    expect(tree.getByDisplayValue('BADCODE')).toBeTruthy();
  });
});
