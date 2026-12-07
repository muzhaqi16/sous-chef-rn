import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import { memoryLifecycle } from '#/test-utils/memoryPlatform';
import { FeatureFlagName } from '#graphql/generated/schemaTypes';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { useFeatureFlag, useServerFeatureFlagsRead } from '../useFeatureFlag';

const USER = 'user-1';

const flags = (
  ...featureFlags: { flag: FeatureFlagName; enabled: boolean }[]
): AnswerOf<typeof MyFeatureFlagsDocument> => ({
  me: { id: USER, featureFlags },
});

/** `hook` on the device of a signed-in person, or of nobody signed in. */
function renderSignedIn<T>(
  hook: () => T,
  server: EdgeServer,
  { signedIn = true, resync = false } = {},
) {
  return renderHookOnDevice(hook, {
    seed: signedIn ? [anAccount({ id: USER })] : [],
    link: server.link,
    resync,
  });
}

describe('useFeatureFlag', () => {
  it('is on where the server turns it on for this user', async () => {
    const server = new EdgeServer().answers(
      MyFeatureFlagsDocument,
      flags({ flag: FeatureFlagName.RecipeCaptureUrl, enabled: true }),
    );
    const { result } = renderSignedIn(
      () => useFeatureFlag('recipeCaptureUrl'),
      server,
    );

    await server.answered(MyFeatureFlagsDocument);
    expect(result.current).toBe(true);
  });

  it('is off where the server turns it off', async () => {
    const server = new EdgeServer().answers(
      MyFeatureFlagsDocument,
      flags({ flag: FeatureFlagName.RecipeCaptureUrl, enabled: false }),
    );
    const { result } = renderSignedIn(
      () => useFeatureFlag('recipeCaptureUrl'),
      server,
    );

    await server.answered(MyFeatureFlagsDocument);
    expect(result.current).toBe(false);
  });

  // The query selects no `state`: an UPGRADE_REQUIRED feature arrives as
  // `enabled: false`, so it stays hidden until there is a paywall to offer.
  it('hides a feature that needs a plan the user does not hold', async () => {
    const server = new EdgeServer().answers(
      MyFeatureFlagsDocument,
      flags(
        { flag: FeatureFlagName.RecipeCaptureUrl, enabled: true },
        { flag: FeatureFlagName.RecipeCapturePhoto, enabled: false },
      ),
    );
    const { result } = renderSignedIn(
      () => ({
        url: useFeatureFlag('recipeCaptureUrl'),
        photo: useFeatureFlag('recipeCapturePhoto'),
      }),
      server,
    );

    await server.answered(MyFeatureFlagsDocument);
    expect(result.current).toEqual({ url: true, photo: false });
  });

  it('keeps its last answer through a re-read that fails', async () => {
    const server = new EdgeServer().answers(
      MyFeatureFlagsDocument,
      flags({ flag: FeatureFlagName.RecipeCaptureUrl, enabled: true }),
    );
    const { result } = renderSignedIn(
      () => useFeatureFlag('recipeCaptureUrl'),
      server,
      { resync: true },
    );
    await server.answered(MyFeatureFlagsDocument);
    expect(result.current).toBe(true);

    // An error answer: a transport failure is retried, and the query keeps
    // its data while it waits.
    server.fails(MyFeatureFlagsDocument, {
      message: 'Internal server error',
      extensions: { code: 'INTERNAL_SERVER_ERROR' },
    });
    act(() => {
      memoryLifecycle().moveTo('background');
      memoryLifecycle().moveTo('active');
    });

    await server.answered(MyFeatureFlagsDocument, 2);
    expect(result.current).toBe(true);
  });

  it('is off before the server has answered', () => {
    const { result } = renderSignedIn(
      () => useFeatureFlag('ingredientPaste'),
      new EdgeServer(),
    );

    expect(result.current).toBe(false);
  });

  it('asks nothing while signed out, and offers nothing', () => {
    const server = new EdgeServer().answers(
      MyFeatureFlagsDocument,
      flags({ flag: FeatureFlagName.IngredientPaste, enabled: true }),
    );

    const { result } = renderSignedIn(
      () => useFeatureFlag('ingredientPaste'),
      server,
      { signedIn: false },
    );

    expect(server.requestsFor(MyFeatureFlagsDocument)).toEqual([]);
    expect(result.current).toBe(false);
  });
});

describe('useServerFeatureFlagsRead', () => {
  it("reads the server's flags for a signed-in user", async () => {
    const server = new EdgeServer().answers(MyFeatureFlagsDocument, flags());

    renderSignedIn(() => useServerFeatureFlagsRead(), server);

    await server.answered(MyFeatureFlagsDocument);
    expect(server.requestsFor(MyFeatureFlagsDocument)).toHaveLength(1);
  });
});
