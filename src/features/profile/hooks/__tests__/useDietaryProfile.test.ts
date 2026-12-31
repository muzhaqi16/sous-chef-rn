import { act } from '@testing-library/react-native';
import { inLanguage } from '#/test-utils/inLanguage';
import { anAccount } from '#/test-utils/builders/account';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  UpdateDietaryProfileDocument,
  AddDietaryRestrictionDocument,
  RemoveDietaryRestrictionDocument,
  UpdateDietaryRestrictionDocument,
} from '#operations/user/user.generated';
import type { RestrictionSeverity } from '#entities/account/domain/dietaryRestriction';
import { alertService } from '#services/alertService';
import { useDietaryProfile } from '../useDietaryProfile';

const PROFILE = {
  id: 'dp-1',
  calorieTarget: 2000,
  proteinTarget: 50,
  carbsTarget: 250,
  fatTarget: 65,
  cooksFor: 2,
  maxCookTimeMinutes: 60,
};

/** The account with a profile and one vegan allergy; none of either with `null`. */
const holding = (profile: typeof PROFILE | null = PROFILE) =>
  anAccount({
    id: 'user-1',
    dietaryProfile: profile,
    restrictions: profile
      ? [{ id: 'r1', diet: 'VEGAN', severity: 'ALLERGY', notes: 'test' }]
      : [],
  });

/** The hook on a device holding `account`, its server answering as `server` does. */
const open = (
  server = new EdgeServer(),
  account: ReturnType<typeof anAccount> | null = holding(),
) =>
  renderHookOnDevice(() => useDietaryProfile(), {
    seed: account ? [account] : [],
    link: server.link,
  }).result;

/** The profile as the server answers a write of it, stating the account's row. */
const profileAnswered = (fields: Partial<typeof PROFILE>) => {
  const { proteinTarget, carbsTarget, fatTarget, ...rest } = {
    ...PROFILE,
    ...fields,
  };
  const written = {
    ...rest,
    proteinTargetGrams: proteinTarget,
    carbsTargetGrams: carbsTarget,
    fatTargetGrams: fatTarget,
    religiousDiet: null,
  };
  return new EdgeServer().answers(UpdateDietaryProfileDocument, {
    updateDietaryProfile: {
      __typename: 'UpdateDietaryProfilePayload',
      dietaryProfile: {
        __typename: 'DietaryProfile',
        ...written,
        // The profile as written carries no restrictions yet.
        restrictions: [],
        user: {
          __typename: 'User',
          id: 'user-1',
          dietaryProfile: { __typename: 'DietaryProfile', ...written },
        },
      },
    },
  });
};

/** Accepts every add, its restriction under the id the client sent. */
const acceptingAdds = (server: EdgeServer) =>
  server.answersFrom(AddDietaryRestrictionDocument, variables => ({
    addRestriction: {
      __typename: 'AddRestrictionPayload',
      dietaryRestriction: {
        id: String(variables.input.id),
        diet: variables.input.restrictionKind.diet ?? null,
        intolerance: variables.input.restrictionKind.intolerance ?? null,
        healthGoal: null,
        religiousDiet: null,
        item: null,
        severity: 'ALLERGY',
        notes: null,
        createdAt: '2025-01-02T00:00:00.000Z',
      },
    },
  }));

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useDietaryProfile', () => {
  it('reads the profile and its restrictions as the device holds them, a food by its name in the app’s language', async () => {
    const result = open(
      undefined,
      anAccount({
        id: 'user-1',
        dietaryProfile: PROFILE,
        restrictions: [
          { id: 'r1', diet: 'VEGAN', severity: 'ALLERGY', notes: 'test' },
          {
            id: 'r2',
            item: { id: 'bacon', name: 'Bacon', names: { es: 'Tocino' } },
          },
        ],
      }),
    );

    expect(result.current.loading).toBe(false);
    expect(result.current.profile).toMatchObject({
      id: 'dp-1',
      proteinTarget: 50,
      maxCookTimeMinutes: 60,
    });
    expect(result.current.restrictions).toMatchObject([
      { id: 'r1', diet: 'VEGAN', severity: 'ALLERGY', notes: 'test' },
      { id: 'r2', item: { id: 'bacon', name: 'Bacon' } },
    ]);
    await inLanguage('es', () => {
      expect(result.current.restrictions?.[1]?.item).toEqual({
        id: 'bacon',
        name: 'Tocino',
      });
    });
  });

  // A sign-in lands the account's row before its feed reads the restrictions.
  it.each([
    ['nothing of the account', null],
    [
      'only its row',
      anAccount({ id: 'user-1', dietaryProfile: PROFILE, held: false }),
    ],
  ])(
    'is loading, its restrictions unknown, while the device holds %s',
    (_label, account) => {
      const result = open(new EdgeServer(), account);

      expect(result.current.loading).toBe(true);
      expect(result.current.restrictions).toBeNull();
      expect(result.current.editableProfile).toBeNull();
    },
  );

  it('offers the server defaults to edit when the user has no profile row', () => {
    const result = open(new EdgeServer(), holding(null));

    expect(result.current.loading).toBe(false);
    expect(result.current.profile).toBeNull();
    expect(result.current.editableProfile).toMatchObject({
      restrictions: [],
      maxCookTimeMinutes: null,
    });
  });

  it('creates the profile once before parallel first restrictions', async () => {
    const server = acceptingAdds(profileAnswered({ id: 'dp-new' }));
    const result = open(server, holding(null));

    const outcomes = await act(() =>
      Promise.all([
        result.current.addDietaryRestriction({ diet: 'VEGAN' }, 'ALLERGY'),
        result.current.addDietaryRestriction(
          { intolerance: 'GLUTEN' },
          'ALLERGY',
        ),
      ]),
    );

    expect(outcomes).toEqual([true, true]);
    expect(server.requestsFor(UpdateDietaryProfileDocument)).toHaveLength(1);
    expect(result.current.profile?.id).toBe('dp-new');
    expect(
      result.current.restrictions?.map(r => r.diet ?? r.intolerance),
    ).toEqual(expect.arrayContaining(['VEGAN', 'GLUTEN']));
    expect(result.current.restrictions).toHaveLength(2);
  });

  // The API reads null as "clear it": a removed limit or target must reach it.
  it('updateDietaryProfile sends null, which clears the field', async () => {
    const server = profileAnswered({ cooksFor: 4 });
    const result = open(server);

    const success = await act(() =>
      result.current.updateDietaryProfile({
        cooksFor: 4,
        calorieTarget: null,
        maxCookTimeMinutes: null,
      }),
    );

    expect(success).toBe(true);
    expect(server.requestsFor(UpdateDietaryProfileDocument)).toEqual([
      { input: { cooksFor: 4, calorieTarget: null, maxCookTimeMinutes: null } },
    ]);
  });

  // The API names each macro target with its unit; a target sent under the
  // app's name would be refused as an unknown field.
  it('updateDietaryProfile sends each macro target in grams', async () => {
    const server = profileAnswered({ proteinTarget: 120, carbsTarget: 300 });
    const result = open(server);

    const success = await act(() =>
      result.current.updateDietaryProfile({
        proteinTarget: 120,
        carbsTarget: 300,
        fatTarget: null,
      }),
    );

    expect(success).toBe(true);
    expect(server.requestsFor(UpdateDietaryProfileDocument)).toEqual([
      {
        input: {
          proteinTargetGrams: 120,
          carbsTargetGrams: 300,
          fatTargetGrams: null,
        },
      },
    ]);
  });

  // A refusal member is `data`, so `!!result.data` read it as success: the
  // sheet closed on a change the server refused, and nothing was said.
  it('updateDietaryProfile reports a refusal as a failure, once', async () => {
    const result = open(
      new EdgeServer().answers(UpdateDietaryProfileDocument, {
        updateDietaryProfile: {
          __typename: 'ValidationError',
          code: 'VALIDATION_FAILED',
          message: 'SERVER PROSE',
          issues: [],
        },
      }),
    );

    const success = await act(() =>
      result.current.updateDietaryProfile({ cooksFor: 5 }),
    );

    expect(success).toBe(false);
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(alertService.alert).not.toHaveBeenCalledWith(
      expect.anything(),
      'SERVER PROSE',
    );
    // The permanent local write is reverted.
    expect(result.current.profile?.cooksFor).toBe(2);
  });

  // Both callers alert on the false return, and a bulk add would stack one
  // alert per restriction on top of theirs.
  it('addDietaryRestriction leaves the alert to its caller', async () => {
    const result = open(
      new EdgeServer().answers(AddDietaryRestrictionDocument, {
        addRestriction: {
          __typename: 'ValidationError',
          code: 'VALIDATION_FAILED',
          message: 'SERVER PROSE',
          issues: [],
        },
      }),
    );

    const success = await act(() =>
      result.current.addDietaryRestriction({ diet: 'VEGAN' }, 'PREFERENCE'),
    );

    expect(success).toBe(false);
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  // Offline the queue answers the local-first add with a null payload, and the
  // onboarding dietary step's Continue still moves on.
  it('addDietaryRestriction counts a queued add as saved', async () => {
    const server = new EdgeServer().answers(AddDietaryRestrictionDocument, {
      addRestriction: null,
    });
    const result = open(server);

    const success = await act(() =>
      result.current.addDietaryRestriction(
        { intolerance: 'PEANUT' },
        'ALLERGY',
        { notes: 'No nuts' },
      ),
    );

    expect(success).toBe(true);
    expect(alertService.alert).not.toHaveBeenCalled();
    // The API takes what a restriction restricts as a one-key `kind`.
    expect(server.requestsFor(AddDietaryRestrictionDocument)).toEqual([
      {
        input: {
          id: expect.any(String),
          restrictionKind: { intolerance: 'PEANUT' },
          severity: 'ALLERGY',
          notes: 'No nuts',
        },
      },
    ]);
    expect(result.current.restrictions?.at(-1)).toMatchObject({
      intolerance: 'PEANUT',
      severity: 'ALLERGY',
    });
  });

  // The server stores a picked product as its root, so the profile lists the
  // concept the restriction covers, never the one brand that was picked.
  it('lists an avoided product by the root the server stored', async () => {
    const server = new EdgeServer().answers(AddDietaryRestrictionDocument, {
      addRestriction: {
        __typename: 'AddRestrictionPayload',
        dietaryRestriction: {
          id: 'r-bacon',
          diet: null,
          intolerance: null,
          healthGoal: null,
          religiousDiet: null,
          item: { id: 'concept-bacon', name: 'Bacon' },
          severity: 'PREFERENCE',
        },
      },
    });
    const result = open(server);

    await act(() =>
      result.current.addDietaryRestriction(
        { item: 'product-smoked-bacon-16oz' },
        'PREFERENCE',
      ),
    );

    expect(server.requestsFor(AddDietaryRestrictionDocument)).toEqual([
      {
        input: expect.objectContaining({
          restrictionKind: { itemId: 'product-smoked-bacon-16oz' },
        }),
      },
    ]);
    expect(
      result.current.restrictions?.find(r => r.id === 'r-bacon')?.item,
    ).toMatchObject({ id: 'concept-bacon', name: 'Bacon' });
  });

  // An add of what the server holds, as of a product whose food is avoided,
  // answers the restriction held, whatever severity was sent.
  it.each([
    ['PREFERENCE', 'ALLERGY', 'ALLERGY'],
    ['ALLERGY', 'PREFERENCE', 'ALLERGY'],
  ] as const)(
    'adds a food held as %s for %s: it ends as %s',
    async (held, asked, ends) => {
      const bacon = (severity: RestrictionSeverity) => ({
        id: 'r-bacon',
        diet: null,
        intolerance: null,
        healthGoal: null,
        religiousDiet: null,
        item: { id: 'concept-bacon', name: 'Bacon' },
        severity,
      });
      const server = new EdgeServer()
        .answers(AddDietaryRestrictionDocument, {
          addRestriction: {
            __typename: 'AddRestrictionPayload',
            converged: true,
            dietaryRestriction: bacon(held),
          },
        })
        .answersFrom(UpdateDietaryRestrictionDocument, ({ input }) => ({
          updateRestriction: {
            __typename: 'UpdateRestrictionPayload',
            dietaryRestriction: bacon(input.severity),
          },
        }));
      const result = open(server);

      const success = await act(() =>
        result.current.addDietaryRestriction({ item: 'smoked-bacon' }, asked),
      );

      expect(success).toBe(true);
      expect(
        result.current.restrictions?.find(({ item }) => item)?.severity,
      ).toBe(ends);
    },
  );

  // NOT_FOUND arrives top-level with no payload, or as the payload.
  const removals: Array<[string, () => EdgeServer]> = [
    [
      'once the server removes it',
      () =>
        new EdgeServer().answers(RemoveDietaryRestrictionDocument, {
          removeRestriction: {
            __typename: 'RemoveRestrictionPayload',
            dietaryRestriction: { id: 'r1' },
          },
        }),
    ],
    [
      'the server says is already gone as a top-level code',
      () =>
        new EdgeServer().fails(
          RemoveDietaryRestrictionDocument,
          aRefusal('NOT_FOUND'),
        ),
    ],
    [
      'the server says is already gone as data',
      () =>
        new EdgeServer().answers(RemoveDietaryRestrictionDocument, {
          removeRestriction: { __typename: 'NotFoundError', code: 'NOT_FOUND' },
        }),
    ],
  ];
  it.each(removals)('takes off a restriction %s', async (_label, server) => {
    const edge = server();
    const result = open(edge);
    expect(result.current.restrictions).toHaveLength(1);

    const success = await act(() =>
      result.current.removeDietaryRestriction('r1'),
    );

    expect(success).toBe(true);
    expect(edge.requestsFor(RemoveDietaryRestrictionDocument)).toEqual([
      { input: { id: 'r1' } },
    ]);
    expect(result.current.restrictions).toHaveLength(0);
    expect(alertService.alert).not.toHaveBeenCalled();
  });
});
