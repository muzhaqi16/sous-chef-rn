import React from 'react';
import { act, screen } from '@testing-library/react-native';
import { Text } from '#components/atoms/Text';
import { anAccount } from '#/test-utils/builders/account';
import { DEVICE_REFRESH_TOKEN } from '#/test-utils/builders/deviceClient';
import {
  appForegrounded,
  EdgeServer,
  renderHookOnDevice,
  renderOnDevice,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { aWaitingWrite } from '#/test-utils/builders/waitingWrites';
import { memoryLifecycle } from '#/test-utils/memoryPlatform';
import { UpdateBrandListDocument } from '#features/profile/hooks/useBrandLists.generated';
import { useRecipeMissingIngredients } from '#features/recipes/hooks/useRecipeMissingIngredients';
import { RecipeMissingIngredientsDocument } from '#features/recipes/hooks/useRecipeMissingIngredients.generated';
import { RefreshTokenDocument } from '#operations/auth/auth.generated';
import {
  sessionAccessToken,
  sessionRefreshToken,
  storeSessionTokens,
} from '#store/sessionAccessors';
import { useAppStateLifecycle } from '../useAppStateLifecycle';

const HOUR_MS = 60 * 60 * 1000;

/** A session's access token that stops working `inMs` from now. */
const tokenExpiringIn = (inMs: number): string => {
  const exp = Math.floor((Date.now() + inMs) / 1000);
  const claims = Buffer.from(JSON.stringify({ exp })).toString('base64url');
  return `e30.${claims}.device`;
};

const flourMissing: AnswerOf<typeof RecipeMissingIngredientsDocument> = {
  recipe: {
    id: 'r1',
    missingIngredientsConnection: { edges: [{ node: { id: 'flour' } }] },
  },
};

/** A server that rotates the session it is asked to refresh. */
const rotating = () =>
  new EdgeServer().answers(RefreshTokenDocument, {
    refresh: {
      __typename: 'RefreshTokenPayload',
      session: { accessToken: 'e30.rotated', refreshToken: 'rotated-refresh' },
    },
  });

/** Stands in for the app's root: the core's lifecycle, and a screen. */
function Launched() {
  useAppStateLifecycle();
  const missing = useRecipeMissingIngredients('r1');
  return <Text>{missing ? [...missing].join(', ') : 'Not known'}</Text>;
}

describe('useAppStateLifecycle', () => {
  it('saves what the app shows as it goes to the background, so a relaunch shows it with no answer', async () => {
    const server = new EdgeServer().answers(
      RecipeMissingIngredientsDocument,
      flourMissing,
    );
    const view = renderOnDevice(<Launched />, {
      link: server.link,
      realLinks: true,
    });
    await server.answered(RecipeMissingIngredientsDocument);
    act(() => {
      memoryLifecycle().moveTo('background');
    });
    server.holds(RecipeMissingIngredientsDocument);

    await view.relaunch();

    expect(screen.getByText('flour')).toBeTruthy();
  });

  it('writes no save as the person comes back from the app switcher, so a kill then loses an answer not yet saved', async () => {
    const server = new EdgeServer().answers(
      RecipeMissingIngredientsDocument,
      flourMissing,
    );
    const view = renderOnDevice(<Launched />, {
      link: server.link,
      realLinks: true,
    });
    await server.answered(RecipeMissingIngredientsDocument);
    act(() => {
      memoryLifecycle().moveTo('inactive');
      memoryLifecycle().moveTo('active');
    });
    server.holds(RecipeMissingIngredientsDocument);

    await view.relaunch();

    expect(screen.getByText('Not known')).toBeTruthy();
  });

  it('refreshes, as the person comes back, a session token about to expire, and holds the pair the server answers', async () => {
    const server = rotating();
    renderHookOnDevice(useAppStateLifecycle, {
      seed: [anAccount({ id: 'user-1' })],
      link: server.link,
      refreshes: true,
    });
    storeSessionTokens({ accessToken: tokenExpiringIn(30 * 1000) });

    await appForegrounded();
    await server.answered(RefreshTokenDocument);

    expect(server.requestsFor(RefreshTokenDocument)).toEqual([
      { input: { token: DEVICE_REFRESH_TOKEN } },
    ]);
    expect(sessionAccessToken()).toBe('e30.rotated');
    expect(sessionRefreshToken()).toBe('rotated-refresh');
  });

  it('sends what waits on the device as the person comes back, refreshing no token far from expiry', async () => {
    const server = rotating().answers(UpdateBrandListDocument, {
      updateBrandList: {
        __typename: 'UpdateBrandListPayload',
        brandList: { id: 'l-1', name: 'Boycott' },
      },
    });
    seedDevice(
      anAccount({
        id: 'user-1',
        brandLists: [{ id: 'l-1', name: 'Boycott', brands: [] }],
      }),
    );
    storeSessionTokens({ accessToken: tokenExpiringIn(HOUR_MS) });
    await aWaitingWrite(server, { listId: 'l-1' });
    renderHookOnDevice(useAppStateLifecycle, {
      link: server.link,
      refreshes: true,
    });

    await appForegrounded();
    await server.receives(UpdateBrandListDocument, 2);

    expect(server.requestsFor(UpdateBrandListDocument)).toHaveLength(2);
    expect(server.requestsFor(RefreshTokenDocument)).toEqual([]);
  });
});
