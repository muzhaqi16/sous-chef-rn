// A session end leaves the next person on the device nothing the last one
// read: what Apollo cached for one account is asked of the server again for
// the next, never answered from the cache.

import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import { useStore } from '#store';
import { holdsSessionTokens } from '#store/slices/authSlice';
import { FeatureFlagName } from '#graphql/generated/schemaTypes';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';

/** The server's flags for `id`, URL capture on or off. */
const flagsFor = (
  id: string,
  enabled: boolean,
): AnswerOf<typeof MyFeatureFlagsDocument> => ({
  me: {
    id,
    featureFlags: [
      { flag: FeatureFlagName.RecipeCaptureUrl, isEnabled: enabled },
    ],
  },
});

it("answers the next person from the server, never from the last one's cache", async () => {
  const server = new EdgeServer().answers(
    MyFeatureFlagsDocument,
    flagsFor('user-1', true),
  );
  const { result } = renderHookOnDevice(
    () => useFeatureFlag('recipeCaptureUrl'),
    {
      seed: [anAccount({ id: 'user-1' })],
      link: server.link,
      realLinks: true,
    },
  );
  await server.answered(MyFeatureFlagsDocument);
  expect(result.current).toBe(true);

  await act(() => useStore.getState().endSession('signed_out'));

  expect(holdsSessionTokens(useStore.getState())).toBe(false);
  expect(useStore.getState().user).toBeNull();

  server.answers(MyFeatureFlagsDocument, flagsFor('user-2', false));
  act(() => {
    useStore.getState().setAuth(
      {
        id: 'user-2',
        email: 'next@example.com',
        isEmailVerified: true,
        isOnboarded: true,
      },
      'next-access',
      'next-refresh',
    );
  });
  await server.answered(MyFeatureFlagsDocument, 2);

  expect(result.current).toBe(false);
});
