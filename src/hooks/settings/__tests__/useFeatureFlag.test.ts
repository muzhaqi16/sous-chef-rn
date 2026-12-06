import { useApolloClient } from '@apollo/client/react';
import {
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import { FeatureFlagName } from '#graphql/generated/schemaTypes';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { useUser } from '#store/useAppStore';
import { useFeatureFlag, useServerFeatureFlagsRead } from '../useFeatureFlag';

jest.mock('#store/useAppStore', () => ({
  ...jest.requireActual('#store/useAppStore'),
  useUser: jest.fn(() => ({ id: 'user-1' })),
}));

const flags = (featureFlags: { flag: FeatureFlagName; enabled: boolean }[]) =>
  recordMock(MyFeatureFlagsDocument, {
    data: { me: { id: 'user-1', featureFlags } },
  });

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  jest
    .mocked(useUser)
    .mockReturnValue({ id: 'user-1' } as ReturnType<typeof useUser>);
});

describe('useFeatureFlag', () => {
  it('is on where the server turns it on for this user', async () => {
    const { result } = renderHookWithApollo(
      () => useFeatureFlag('recipeCaptureUrl'),
      {
        operationMocks: [
          flags([{ flag: FeatureFlagName.RecipeCaptureUrl, enabled: true }])
            .mock,
        ],
      },
    );

    await drainTimers();
    expect(result.current).toBe(true);
  });

  it('is off where the server turns it off', async () => {
    const answer = flags([
      { flag: FeatureFlagName.RecipeCaptureUrl, enabled: false },
    ]);
    const { result } = renderHookWithApollo(
      () => useFeatureFlag('recipeCaptureUrl'),
      { operationMocks: [answer.mock] },
    );

    await drainTimers();
    expect(answer.fired).toHaveLength(1);
    expect(result.current).toBe(false);
  });

  // The query selects no `state`: an UPGRADE_REQUIRED feature arrives as
  // `enabled: false`, so it stays hidden until there is a paywall to offer.
  it('hides a feature that needs a plan the user does not hold', async () => {
    const answer = flags([
      { flag: FeatureFlagName.RecipeCaptureUrl, enabled: true },
      { flag: FeatureFlagName.RecipeCapturePhoto, enabled: false },
    ]);
    const { result } = renderHookWithApollo(
      () => ({
        url: useFeatureFlag('recipeCaptureUrl'),
        photo: useFeatureFlag('recipeCapturePhoto'),
      }),
      { operationMocks: [answer.mock] },
    );

    await drainTimers();
    expect(result.current.url).toBe(true);
    expect(result.current.photo).toBe(false);
  });

  it('keeps its last answer through a re-read that fails', async () => {
    const answered = flags([
      { flag: FeatureFlagName.RecipeCaptureUrl, enabled: true },
    ]);
    const failed = recordMock(MyFeatureFlagsDocument, {
      error: new Error('Network request failed'),
    });
    const { result } = renderHookWithApollo(
      () => ({
        enabled: useFeatureFlag('recipeCaptureUrl'),
        client: useApolloClient(),
      }),
      { operationMocks: [{ ...answered.mock, maxUsageCount: 1 }, failed.mock] },
    );
    await drainTimers();
    expect(result.current.enabled).toBe(true);

    await drained(() =>
      result.current.client
        .refetchQueries({ include: [MyFeatureFlagsDocument] })
        .catch(() => undefined),
    );

    expect(failed.fired).toHaveLength(1);
    expect(result.current.enabled).toBe(true);
  });

  it('is off before the server has answered', () => {
    const { result } = renderHookWithApollo(
      () => useFeatureFlag('ingredientPaste'),
      { operationMocks: [] },
    );

    expect(result.current).toBe(false);
  });

  it('asks nothing while signed out, and offers nothing', () => {
    jest.mocked(useUser).mockReturnValue(null);
    const answer = flags([
      { flag: FeatureFlagName.IngredientPaste, enabled: true },
    ]);

    const { result } = renderHookWithApollo(
      () => useFeatureFlag('ingredientPaste'),
      { operationMocks: [answer.mock] },
    );

    expect(answer.fired).toEqual([]);
    expect(result.current).toBe(false);
  });
});

describe('useServerFeatureFlagsRead', () => {
  it("reads the server's flags for a signed-in user", async () => {
    const read = flags([]);
    renderHookWithApollo(() => useServerFeatureFlagsRead(), {
      operationMocks: [read.mock],
    });
    await drainTimers();

    expect(read.fired).toHaveLength(1);
  });
});
