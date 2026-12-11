import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { UpdateDietaryProfileDocument } from '#operations/user/user.generated';
import {
  initialOnboardingProgress,
  useOnboardingProgressStore,
} from '#features/onboarding/store/onboardingProgressStore';
import { useHouseholdAnswer } from '../useHouseholdAnswer';

// What the step sends on a tap is pinned in HouseholdStepScreen.test.tsx;
// this pins which counts are sent at all.
const queueing = () =>
  new EdgeServer().answers(UpdateDietaryProfileDocument, {
    updateDietaryProfile: null,
  });

async function answer(server: EdgeServer, count: number) {
  const { result } = renderHookOnDevice(() => useHouseholdAnswer(), {
    seed: [anAccount({ id: 'user-1', dietaryProfile: { id: 'dp-1' } })],
    link: server.link,
  });
  await act(async () => {
    await result.current.answer(count);
  });
}

const recorded = () => useOnboardingProgressStore.getState().cooksFor;

beforeEach(() => {
  useOnboardingProgressStore.setState({ ...initialOnboardingProgress });
});

describe('useHouseholdAnswer', () => {
  it('saves a count up to 20', async () => {
    const server = queueing();

    await answer(server, 20);

    expect(server.requestsFor(UpdateDietaryProfileDocument)).toEqual([
      { input: { cooksFor: 20 } },
    ]);
    expect(recorded()).toBe(20);
  });

  it('claims no count the server refused', async () => {
    const server = new EdgeServer().answers(UpdateDietaryProfileDocument, {
      updateDietaryProfile: {
        __typename: 'ValidationError',
        code: 'VALIDATION_FAILED',
        issues: [{ path: 'cooksFor' }],
      },
    });

    await answer(server, 4);

    expect(recorded()).toBeNull();
  });

  it.each([0, 21, 2.5])('never sends %p', async count => {
    const server = queueing();

    await answer(server, count);

    expect(server.requestsFor(UpdateDietaryProfileDocument)).toEqual([]);
    expect(recorded()).toBeNull();
  });
});
