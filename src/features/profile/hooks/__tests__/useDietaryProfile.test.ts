'use no memo';

import type { MockFor, MockDataFor } from '#/test-utils/apolloMockProvider';
import {
  inputOf,
  landListSeed,
  recordMock,
  renderHookWithApollo,
  seedAccount,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import {
  UpdateDietaryProfileDocument,
  AddDietaryRestrictionDocument,
  RemoveDietaryRestrictionDocument,
} from '#operations/user/user.generated';
import {
  Diet,
  ErrorCode,
  Intolerance,
  RestrictionSeverity,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import type { RootState } from '#store/index';
import { alertService } from '#services/alertService';
import type { AccountFields } from '#entities/user/accountRows.generated';
import { useDietaryProfile } from '../useDietaryProfile';

jest.mock('#store/useAppStore', () => {
  const getState = () => ({ user: { id: 'user-1' } } as Partial<RootState>);
  return {
    useAppStore: jest.fn(
      <T>(selector: (state: RootState) => T): T =>
        selector(getState() as RootState),
    ),
    useUser: () => getState().user,
    useUserId: () => getState().user?.id,
  };
});

const PROFILE: NonNullable<AccountFields['dietaryProfile']> = {
  __typename: 'DietaryProfile',
  id: 'dp-1',
  calorieTarget: 2000,
  proteinTarget: 50,
  carbsTarget: 250,
  fatTarget: 65,
  cooksFor: 2,
  maxCookTimeMinutes: 60,
  religiousDiet: null,
};

/** The account as its feed lands it: a profile and one vegan restriction. */
function holdProfile(profile: typeof PROFILE | null = PROFILE) {
  if (profile) {
    landListSeed({
      __typename: 'DietaryRestriction',
      id: 'r1',
      diet: Diet.Vegan,
      intolerance: null,
      healthGoal: null,
      religiousDiet: null,
      item: null,
      severity: RestrictionSeverity.Allergy,
      notes: 'test',
      createdAt: '2025-01-01T00:00:00.000Z',
    });
  }
  seedAccount({ id: 'user-1', dietaryProfile: profile });
}

/** The profile as the server answers a write of it, stating the account's row. */
const profileAnswer = (
  fields: Partial<typeof PROFILE>,
): MockDataFor<typeof UpdateDietaryProfileDocument> => {
  const dietaryProfile = { ...PROFILE, ...fields };
  return {
    updateDietaryProfile: {
      __typename: 'UpdateDietaryProfilePayload',
      dietaryProfile: {
        ...dietaryProfile,
        // The profile as written carries no restrictions yet.
        restrictions: [],
        user: { __typename: 'User', id: 'user-1', dietaryProfile },
      },
    },
  };
};

/** An add the server accepts, its restriction under the id the client sent. */
const added = (
  fields: { diet?: Diet | null; intolerance?: Intolerance | null },
  uses = 1,
) =>
  recordMock(AddDietaryRestrictionDocument, {
    maxUsageCount: uses,
    dataFor: (
      variables,
    ): MockDataFor<typeof AddDietaryRestrictionDocument> => ({
      addRestriction: {
        __typename: 'AddRestrictionPayload',
        dietaryRestriction: {
          __typename: 'DietaryRestriction',
          id: String(inputOf(variables).id),
          diet: fields.diet ?? null,
          intolerance: fields.intolerance ?? null,
          healthGoal: null,
          religiousDiet: null,
          item: null,
          severity: RestrictionSeverity.Allergy,
          notes: null,
          createdAt: '2025-01-02T00:00:00.000Z',
        },
      },
    }),
  });

function buildRemoveRestrictionMock(): MockFor<
  typeof RemoveDietaryRestrictionDocument
> {
  return {
    request: {
      query: RemoveDietaryRestrictionDocument,
      variables: () => true,
    },
    result: {
      data: {
        removeRestriction: {
          __typename: 'RemoveRestrictionPayload',
          dietaryRestriction: {
            __typename: 'DietaryRestriction',
            id: 'r1',
          },
        },
      },
    },
  };
}

jest.mock('#hooks/app/useIsApiUnavailable', () => ({
  useIsApiUnavailable: () => false,
}));

beforeEach(() => {
  jest.useFakeTimers();
  openReplicaForSeeds();
});

afterEach(() => {
  dropReplicaForSeeds();
  jest.useRealTimers();
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useDietaryProfile', () => {
  it('returns profile data correctly', () => {
    holdProfile();
    const { result } = renderHookWithApollo(() => useDietaryProfile(), {
      operationMocks: [],
    });

    expect(result.current.loading).toBe(false);
    expect(result.current.profile).not.toBeNull();
    expect(result.current.profile?.id).toBe('dp-1');
    expect(result.current.profile?.restrictions).toHaveLength(1);
    expect(result.current.profile?.maxCookTimeMinutes).toBe(60);
  });

  it('is loading until the account is held', () => {
    const { result } = renderHookWithApollo(() => useDietaryProfile(), {
      operationMocks: [],
    });

    expect(result.current.loading).toBe(true);
  });

  it('returns null profile when no data', () => {
    holdProfile(null);
    const { result } = renderHookWithApollo(() => useDietaryProfile(), {
      operationMocks: [],
    });

    expect(result.current.loading).toBe(false);

    expect(result.current.profile).toBeNull();
  });

  it('offers the server defaults to edit when the user has no profile row', () => {
    holdProfile(null);
    const { result } = renderHookWithApollo(() => useDietaryProfile(), {
      operationMocks: [],
    });

    expect(result.current.editableProfile).not.toBeNull();

    expect(result.current.profile).toBeNull();
    expect(result.current.editableProfile).toMatchObject({
      restrictions: [],
      maxCookTimeMinutes: null,
    });
  });

  it('has nothing to edit before the account is held', () => {
    const { result } = renderHookWithApollo(() => useDietaryProfile(), {
      operationMocks: [],
    });

    expect(result.current.editableProfile).toBeNull();
  });

  it('creates the profile once before parallel first restrictions', async () => {
    holdProfile(null);
    const createMock = recordMock(UpdateDietaryProfileDocument, {
      data: profileAnswer({ id: 'dp-new' }),
    });
    const { result } = renderHookWithApollo(() => useDietaryProfile(), {
      operationMocks: [
        createMock.mock,
        added({ diet: Diet.Vegan }).mock,
        added({ intolerance: Intolerance.Gluten }).mock,
      ],
    });
    expect(result.current.editableProfile).not.toBeNull();

    let outcomes: boolean[] = [];
    outcomes = await drained(() =>
      Promise.all([
        result.current.addDietaryRestriction(
          { diet: Diet.Vegan },
          RestrictionSeverity.Allergy,
        ),
        result.current.addDietaryRestriction(
          { intolerance: Intolerance.Gluten },
          RestrictionSeverity.Allergy,
        ),
      ]),
    );

    expect(outcomes).toEqual([true, true]);
    expect(createMock.fired).toHaveLength(1);
    await drainTimers();
    expect(result.current.profile?.id).toBe('dp-new');
    expect(
      result.current.profile?.restrictions.map(r => r.diet ?? r.intolerance),
    ).toEqual(expect.arrayContaining([Diet.Vegan, Intolerance.Gluten]));
    expect(result.current.profile?.restrictions).toHaveLength(2);
  });

  it('maps restriction fields correctly', () => {
    holdProfile();
    const { result } = renderHookWithApollo(() => useDietaryProfile(), {
      operationMocks: [],
    });

    const restriction = result.current.profile?.restrictions[0];

    expect(restriction?.id).toBe('r1');
    expect(restriction?.diet).toBe(Diet.Vegan);
    expect(restriction?.severity).toBe(RestrictionSeverity.Allergy);
    expect(restriction?.notes).toBe('test');
  });

  // The API reads null as "clear it": a removed limit or target must reach it.
  it('updateDietaryProfile sends null, which clears the field', async () => {
    const updated = recordMock(UpdateDietaryProfileDocument, {
      data: profileAnswer({ cooksFor: 4 }),
    });
    holdProfile();
    const { result } = renderHookWithApollo(() => useDietaryProfile(), {
      operationMocks: [updated.mock],
    });

    await drainTimers();
    expect(result.current.loading).toBe(false);

    let success: boolean = false;
    success = await drained(() =>
      result.current.updateDietaryProfile({
        cooksFor: 4,
        calorieTarget: null,
        maxCookTimeMinutes: null,
      }),
    );

    expect(success).toBe(true);
    expect(updated.fired).toHaveLength(1);
    expect(inputOf(updated.fired[0]!)).toEqual({
      cooksFor: 4,
      calorieTarget: null,
      maxCookTimeMinutes: null,
    });
  });

  // A refusal member is `data`, so `!!result.data` read it as success: the
  // sheet closed on a change the server refused, and nothing was said.
  it('updateDietaryProfile reports a refusal as a failure, once', async () => {
    const refused: MockFor<typeof UpdateDietaryProfileDocument> = {
      request: { query: UpdateDietaryProfileDocument, variables: () => true },
      result: {
        data: {
          updateDietaryProfile: {
            __typename: 'ValidationError',
            code: ErrorCode.ValidationFailed,
            message: 'SERVER PROSE',
            issues: [],
          },
        },
      },
    };
    holdProfile();
    const { result } = renderHookWithApollo(() => useDietaryProfile(), {
      operationMocks: [refused],
    });

    await drainTimers();
    expect(result.current.loading).toBe(false);

    let success = true;
    success = await drained(() =>
      result.current.updateDietaryProfile({ cooksFor: 5 }),
    );

    expect(success).toBe(false);
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(alertService.alert).not.toHaveBeenCalledWith(
      expect.anything(),
      'SERVER PROSE',
    );
    // The permanent local write is reverted.
    await drainTimers();
    expect(result.current.profile?.cooksFor).toBe(2);
  });

  // Both callers alert on the false return, and a bulk add would stack one
  // alert per restriction on top of theirs.
  it('addDietaryRestriction leaves the alert to its caller', async () => {
    const refused: MockFor<typeof AddDietaryRestrictionDocument> = {
      request: { query: AddDietaryRestrictionDocument, variables: () => true },
      result: {
        data: {
          addRestriction: {
            __typename: 'ValidationError',
            code: ErrorCode.ValidationFailed,
            message: 'SERVER PROSE',
            issues: [],
          },
        },
      },
    };
    holdProfile();
    const { result } = renderHookWithApollo(() => useDietaryProfile(), {
      operationMocks: [refused],
    });

    await drainTimers();
    expect(result.current.loading).toBe(false);

    let success = true;
    success = await drained(() =>
      result.current.addDietaryRestriction(
        { diet: Diet.Vegan },
        RestrictionSeverity.Preference,
      ),
    );

    expect(success).toBe(false);
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  // Offline the queue answers the local-first add with a null payload, and the
  // onboarding dietary step's Continue still moves on.
  it('addDietaryRestriction counts a queued add as saved', async () => {
    const queued = recordMock(AddDietaryRestrictionDocument, {
      data: { addRestriction: null },
      partial: true,
    });
    holdProfile();
    const { result } = renderHookWithApollo(() => useDietaryProfile(), {
      operationMocks: [queued.mock],
    });

    await drainTimers();
    expect(result.current.loading).toBe(false);

    let success = false;
    success = await drained(() =>
      result.current.addDietaryRestriction(
        { intolerance: Intolerance.Peanut },
        RestrictionSeverity.Allergy,
      ),
    );

    expect(queued.fired).toHaveLength(1);
    expect(success).toBe(true);
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(result.current.profile?.restrictions.at(-1)).toMatchObject({
      intolerance: Intolerance.Peanut,
      severity: RestrictionSeverity.Allergy,
    });
  });

  // The API takes what a restriction restricts as a one-key `kind`.
  it('addDietaryRestriction sends the restriction as its kind', async () => {
    const add = added({ diet: Diet.Vegan });
    holdProfile();
    const { result } = renderHookWithApollo(() => useDietaryProfile(), {
      operationMocks: [add.mock],
    });

    await drainTimers();
    expect(result.current.loading).toBe(false);

    let success: boolean = false;
    success = await drained(() =>
      result.current.addDietaryRestriction(
        { diet: Diet.Vegan },
        RestrictionSeverity.Allergy,
        'No animal products',
      ),
    );

    expect(success).toBe(true);
    expect(add.fired).toContainEqual({
      input: expect.objectContaining({
        id: expect.any(String),
        kind: { diet: Diet.Vegan },
        severity: RestrictionSeverity.Allergy,
      }),
    });
  });

  // The server stores a picked product as its root, so the profile lists the
  // concept the restriction covers, never the one brand that was picked.
  it('lists an avoided product by the root the server stored', async () => {
    const add = recordMock(AddDietaryRestrictionDocument, {
      data: {
        addRestriction: {
          __typename: 'AddRestrictionPayload',
          dietaryRestriction: {
            __typename: 'DietaryRestriction',
            id: 'r-bacon',
            diet: null,
            intolerance: null,
            healthGoal: null,
            religiousDiet: null,
            item: { __typename: 'Item', id: 'concept-bacon', name: 'Bacon' },
            severity: RestrictionSeverity.Preference,
          },
        },
      },
    });
    holdProfile();
    const { result } = renderHookWithApollo(() => useDietaryProfile(), {
      operationMocks: [add.mock],
    });

    await drainTimers();
    expect(result.current.loading).toBe(false);

    await drained(() =>
      result.current.addDietaryRestriction(
        { item: 'product-smoked-bacon-16oz' },
        RestrictionSeverity.Preference,
      ),
    );

    expect(add.fired).toEqual([
      {
        input: expect.objectContaining({
          kind: { item: 'product-smoked-bacon-16oz' },
        }),
      },
    ]);
    await drainTimers();
    expect(
      result.current.profile?.restrictions.find(r => r.id === 'r-bacon')?.item,
    ).toMatchObject({ id: 'concept-bacon', name: 'Bacon' });
  });

  it('removeDietaryRestriction calls mutation', async () => {
    holdProfile();
    const { result } = renderHookWithApollo(() => useDietaryProfile(), {
      operationMocks: [buildRemoveRestrictionMock()],
    });

    await drainTimers();
    expect(result.current.loading).toBe(false);

    let success: boolean = false;
    success = await drained(() =>
      result.current.removeDietaryRestriction('r1'),
    );

    expect(success).toBe(true);
  });

  // NOT_FOUND arrives top-level with no payload for an `update`.
  const goneResults: Array<
    [string, MockFor<typeof RemoveDietaryRestrictionDocument>['result']]
  > = [
    [
      'as a top-level code',
      {
        data: null,
        errors: [
          {
            message: 'gone',
            extensions: { code: TopLevelErrorCode.NotFound },
          },
        ],
      },
    ],
    [
      'as data',
      {
        data: {
          removeRestriction: {
            __typename: 'NotFoundError',
            code: ErrorCode.NotFound,
          },
        },
      },
    ],
  ];
  it.each(goneResults)(
    'takes off a restriction the server says is already gone %s',
    async (_label, result) => {
      const gone: MockFor<typeof RemoveDietaryRestrictionDocument> = {
        request: {
          query: RemoveDietaryRestrictionDocument,
          variables: () => true,
        },
        result,
      };
      holdProfile();
      const { result: hook } = renderHookWithApollo(() => useDietaryProfile(), {
        operationMocks: [gone],
      });
      await drainTimers();
      expect(hook.current.profile?.restrictions).toHaveLength(1);

      let success = false;
      success = await drained(() =>
        hook.current.removeDietaryRestriction('r1'),
      );

      expect(success).toBe(true);
      await drainTimers();
      expect(hook.current.profile?.restrictions).toHaveLength(0);
      expect(alertService.alert).not.toHaveBeenCalled();
    },
  );
});
