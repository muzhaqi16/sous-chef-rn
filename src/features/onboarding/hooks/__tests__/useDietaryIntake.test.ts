import { act } from '@testing-library/react-native';
import { anAccount, type RestrictionSeed } from '#/test-utils/builders/account';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import {
  holdingRestrictions,
  restrictionSaves,
  restrictionsAnswered,
  takenOff,
} from '#/test-utils/builders/restrictions';
import {
  AddDietaryRestrictionDocument,
  BulkUpdateDietaryRestrictionsDocument,
  RemoveDietaryRestrictionDocument,
  UpdateDietaryProfileDocument,
  UpdateDietaryRestrictionDocument,
} from '#operations/user/user.generated';
import { useOnboardingProgressStore } from '#features/onboarding/store/onboardingProgressStore';
import type {
  DietarySelection,
  HeldAnswers,
} from '#features/onboarding/domain/dietarySelection';
import { useDietaryIntake, type IntakeOutcome } from '../useDietaryIntake';

const NONE: DietarySelection = {
  allergens: [],
  diets: [],
  foods: [],
  religiousDiet: null,
};

/** A server that takes every dietary write as queued. */
const queueing = () =>
  new EdgeServer()
    .answers(AddDietaryRestrictionDocument, { addRestriction: null })
    .answers(UpdateDietaryRestrictionDocument, { updateRestriction: null })
    .answers(RemoveDietaryRestrictionDocument, { removeRestriction: null })
    .answers(BulkUpdateDietaryRestrictionsDocument, {
      bulkUpdateRestrictions: null,
    })
    .answers(UpdateDietaryProfileDocument, { updateDietaryProfile: null });

/** The step's intake over a profile holding `restrictions`. */
function intake(
  server: EdgeServer,
  {
    restrictions = [],
    religiousDiet = null,
  }: {
    restrictions?: readonly RestrictionSeed[];
    religiousDiet?: 'HALAL' | 'KOSHER' | null;
  } = {},
) {
  return renderHookOnDevice(() => useDietaryIntake(), {
    seed: [
      anAccount({
        id: 'user-1',
        dietaryProfile: { id: 'dp-1', religiousDiet },
        restrictions,
      }),
    ],
    link: server.link,
  }).result;
}

async function save(
  result: ReturnType<typeof intake>,
  selection: DietarySelection,
  shown: HeldAnswers | null = null,
) {
  let outcome: IntakeOutcome | null = null;
  await act(async () => {
    outcome = await result.current.save(selection, shown);
  });
  return outcome;
}

/** The id the `nth` save minted for its first new restriction. */
const mintedIn = (server: EdgeServer, nth = 0): unknown => {
  const input = restrictionSaves(server)[nth]?.[0]?.newRestriction;
  return input && typeof input === 'object' && 'id' in input
    ? input.id
    : undefined;
};

beforeEach(() => {
  useOnboardingProgressStore.setState({ dietarySaved: false });
});

describe('useDietaryIntake', () => {
  it('adds the answers in one request, each with its severity, and the religious diet to the profile', async () => {
    const server = queueing();
    const result = intake(server);

    const outcome = await save(result, {
      allergens: [{ value: 'PEANUT', severity: 'ALLERGY' }],
      diets: ['VEGETARIAN', 'KETO'],
      foods: [{ id: 'bacon', name: 'Bacon', severity: 'PREFERENCE' }],
      religiousDiet: 'HALAL',
    });

    expect(outcome).toBe('saved');
    expect(restrictionSaves(server)).toMatchObject([
      [
        {
          newRestriction: {
            restrictionKind: { intolerance: 'PEANUT' },
            severity: 'ALLERGY',
          },
        },
        {
          newRestriction: {
            restrictionKind: { diet: 'VEGETARIAN' },
            severity: 'PREFERENCE',
          },
        },
        { newRestriction: { restrictionKind: { diet: 'KETO' } } },
        {
          newRestriction: {
            restrictionKind: { itemId: 'bacon' },
            severity: 'PREFERENCE',
          },
        },
      ],
    ]);
    expect(server.requestsFor(UpdateDietaryProfileDocument)).toEqual([
      { input: { religiousDiet: 'HALAL' } },
    ]);
    expect(useOnboardingProgressStore.getState().dietarySaved).toBe(true);
  });

  it('reports a refused add, and claims nothing saved', async () => {
    const server = queueing().answers(AddDietaryRestrictionDocument, {
      addRestriction: {
        __typename: 'ValidationError',
        code: 'VALIDATION_FAILED',
        issues: [],
      },
    });
    const result = intake(server);

    const outcome = await save(result, { ...NONE, diets: ['KETO'] });

    expect(outcome).toBe('failed');
    expect(useOnboardingProgressStore.getState().dietarySaved).toBe(false);
  });

  // Continue again sends what the first press could not save, and that alone.
  it('keeps the answers that stand when one is refused, and sends that one again', async () => {
    let refuses = true;
    const server = queueing().answersFrom(
      BulkUpdateDietaryRestrictionsDocument,
      ({ input }) =>
        restrictionsAnswered(input, ({ newRestriction }) =>
          refuses && newRestriction?.restrictionKind.diet
            ? 'VALIDATION_FAILED'
            : null,
        ),
    );
    const result = intake(server);
    const answers: DietarySelection = {
      ...NONE,
      allergens: [{ value: 'PEANUT', severity: 'ALLERGY' }],
      diets: ['KETO'],
    };

    expect(await save(result, answers)).toBe('failed');
    expect(result.current.held).toMatchObject({
      allergens: [{ value: 'PEANUT' }],
      diets: [],
    });

    refuses = false;
    expect(await save(result, answers)).toBe('saved');
    expect(restrictionSaves(server).slice(1)).toMatchObject([
      [{ newRestriction: { restrictionKind: { diet: 'KETO' } } }],
    ]);
  });

  it('sends nothing twice, and undoes only its own add, never what was there before', async () => {
    const server = queueing();
    const result = intake(server, {
      restrictions: [{ id: 'r-old', diet: 'VEGAN' }],
    });
    const sesame: DietarySelection = {
      ...NONE,
      allergens: [{ value: 'SESAME', severity: 'ALLERGY' }],
    };

    await save(result, sesame);
    await save(result, sesame);
    expect(restrictionSaves(server)).toMatchObject([
      [
        {
          newRestriction: {
            restrictionKind: { intolerance: 'SESAME' },
            severity: 'ALLERGY',
          },
        },
      ],
    ]);

    await save(result, NONE);

    expect(restrictionSaves(server).slice(1)).toEqual([
      [{ removal: { id: mintedIn(server), expectedSeverity: 'ALLERGY' } }],
    ]);
    expect(useOnboardingProgressStore.getState().dietarySaved).toBe(false);
  });

  it('never adds a kind the profile already holds', async () => {
    const server = queueing();
    const result = intake(server, {
      restrictions: [{ id: 'r-1', intolerance: 'PEANUT', severity: 'ALLERGY' }],
    });

    await save(result, {
      ...NONE,
      allergens: [{ value: 'PEANUT', severity: 'ALLERGY' }],
    });

    expect(restrictionSaves(server)).toEqual([]);
  });

  it('removes a saved answer the step showed and the user deselected', async () => {
    const server = queueing();
    const result = intake(server, {
      restrictions: [
        { id: 'r-veg', diet: 'VEGETARIAN' },
        { id: 'r-gluten', diet: 'GLUTEN_FREE' },
      ],
    });
    const shown = result.current.held;
    expect(shown?.diets).toEqual(['VEGETARIAN']);

    await save(result, NONE, shown);

    // The constraint was never shown, so it stays.
    expect(restrictionSaves(server)).toEqual([
      [{ removal: { id: 'r-veg', expectedSeverity: 'PREFERENCE' } }],
    ]);
  });

  it('puts a diet in the place of the one it rules out, never beside it', async () => {
    const server = queueing();
    const result = intake(server, {
      restrictions: [{ id: 'r-veg', diet: 'VEGETARIAN' }],
    });

    await save(result, { ...NONE, diets: ['VEGAN'] }, result.current.held);

    expect(restrictionSaves(server)).toMatchObject([
      [
        {
          newRestriction: {
            restrictionKind: { diet: 'VEGAN' },
            replaces: { id: 'r-veg', expectedSeverity: 'PREFERENCE' },
          },
        },
      ],
    ]);
    expect(result.current.held?.diets).toEqual(['VEGAN']);

    await save(result, { ...NONE, diets: ['PESCETARIAN'] });
    expect(result.current.held?.diets).toEqual(['PESCETARIAN']);
    expect(restrictionSaves(server).slice(1)).toMatchObject([
      [{ newRestriction: { replaces: { id: mintedIn(server) } } }],
    ]);
  });

  it('puts a diet in the place of one of its group the step did not show', async () => {
    const server = queueing();
    const result = intake(server, {
      restrictions: [{ id: 'r-veg', diet: 'VEGETARIAN' }],
    });

    await save(result, { ...NONE, diets: ['VEGAN'] });

    expect(restrictionSaves(server)).toMatchObject([
      [
        {
          newRestriction: {
            restrictionKind: { diet: 'VEGAN' },
            replaces: { id: 'r-veg', expectedSeverity: 'PREFERENCE' },
          },
        },
      ],
    ]);
    expect(result.current.held?.diets).toEqual(['VEGAN']);
  });

  const dairy = (severity: 'ALLERGY' | 'INTOLERANCE'): DietarySelection => ({
    ...NONE,
    allergens: [{ value: 'DAIRY', severity }],
  });

  const heldDairy = (severity: RestrictionSeed['severity']) => ({
    id: 'r-dairy',
    intolerance: 'DAIRY' as const,
    severity,
  });

  it('changes the severity of its own answer in place, and still undoes it', async () => {
    const server = queueing();
    const result = intake(server);
    await save(result, dairy('ALLERGY'));

    await save(result, dairy('INTOLERANCE'));

    const id = mintedIn(server);
    expect(restrictionSaves(server).slice(1)).toEqual([
      [
        {
          severityChange: {
            id,
            severity: 'INTOLERANCE',
            expectedSeverity: 'ALLERGY',
          },
        },
      ],
    ]);

    await save(result, NONE);
    expect(restrictionSaves(server).slice(2)).toEqual([
      [{ removal: { id, expectedSeverity: 'INTOLERANCE' } }],
    ]);
  });

  describe('a saved answer shown with another severity', () => {
    const switched = async (server: EdgeServer) => {
      const result = intake(server, {
        restrictions: [
          { id: 'r-dairy', intolerance: 'DAIRY', severity: 'INTOLERANCE' },
        ],
      });
      return save(result, dairy('ALLERGY'), result.current.held);
    };

    it('changes on the profile, never taken off', async () => {
      const server = queueing();

      expect(await switched(server)).toBe('saved');

      expect(restrictionSaves(server)).toEqual([
        [{ severityChange: { id: 'r-dairy', severity: 'ALLERGY' } }],
      ]);
    });

    it('is added again when another device took it off', async () => {
      const server = queueing().fails(
        UpdateDietaryRestrictionDocument,
        aRefusal('NOT_FOUND'),
      );

      expect(await switched(server)).toBe('saved');

      expect(restrictionSaves(server).slice(1)).toMatchObject([
        [
          {
            newRestriction: {
              restrictionKind: { intolerance: 'DAIRY' },
              severity: 'ALLERGY',
            },
          },
        ],
      ]);
    });

    it('is reported when the change is refused', async () => {
      const server = queueing().fails(
        UpdateDietaryRestrictionDocument,
        aRefusal('FORBIDDEN'),
      );

      expect(await switched(server)).toBe('failed');

      expect(restrictionSaves(server)).toHaveLength(1);
    });
  });

  /** Changes another device made, as the feed lands them. */
  const changesElsewhere = (change: Seed) =>
    act(async () => seedDevice(change));

  const profileOf = (
    restrictions: readonly RestrictionSeed[],
    religiousDiet: 'HALAL' | 'KOSHER' | null = null,
  ) =>
    anAccount({
      id: 'user-1',
      dietaryProfile: { id: 'dp-1', religiousDiet },
      restrictions,
    });

  const ELSEWHERE: [string, (id: string) => Seed][] = [
    ['stricter', id => profileOf([{ ...heldDairy('ALLERGY'), id }])],
    ['milder', id => profileOf([{ ...heldDairy('PREFERENCE'), id }])],
    ['no longer there', takenOff],
  ];
  it.each(ELSEWHERE)(
    'leaves an answer nobody touched as another device made it, and says so: %s',
    async (_, change) => {
      const server = queueing();
      const result = intake(server, {
        restrictions: [heldDairy('INTOLERANCE')],
      });
      const shown = result.current.held;
      await changesElsewhere(change('r-dairy'));
      expect(result.current.held?.saved).not.toEqual(shown?.saved);

      const outcome = await save(result, dairy('INTOLERANCE'), shown);

      expect(restrictionSaves(server)).toEqual([]);
      expect(outcome).toBe('changed');
    },
  );

  it.each(ELSEWHERE)(
    'leaves an answer saved here as another device made it since, and says so: %s',
    async (_, change) => {
      const server = new EdgeServer();
      holdingRestrictions(server, []);
      const result = intake(server);
      const answers = dairy('INTOLERANCE');
      expect(await save(result, answers)).toBe('saved');
      await changesElsewhere(change(String(mintedIn(server))));

      expect(await save(result, answers)).toBe('changed');
      expect(restrictionSaves(server)).toHaveLength(1);

      // Said once: what the profile holds now is what the step starts from.
      const { held } = result.current;
      expect(await save(result, { ...NONE, ...held }, held)).toBe('saved');
    },
  );

  // Nothing on the device says what the food is, so its row comes with the answer.
  it('says nothing of an answer saved here that the profile doesn’t list yet', async () => {
    const server = queueing();
    const result = intake(server);
    const answers: DietarySelection = {
      ...NONE,
      foods: [{ id: 'bacon', name: 'Bacon', severity: 'PREFERENCE' }],
    };
    expect(await save(result, answers)).toBe('saved');
    expect(result.current.held?.foods).toEqual([]);

    expect(await save(result, answers)).toBe('saved');

    expect(restrictionSaves(server)).toHaveLength(1);
  });

  it('leaves a diet nobody touched as strict as the profile holds it', async () => {
    const server = queueing();
    const result = intake(server, {
      restrictions: [{ id: 'r-vegan', diet: 'VEGAN', severity: 'ALLERGY' }],
    });

    await save(result, { ...NONE, diets: ['VEGAN'] }, result.current.held);

    expect(restrictionSaves(server)).toEqual([]);
  });

  it('leaves an answer another device made stricter when it is made milder here, and says so', async () => {
    const server = new EdgeServer();
    const onServer = holdingRestrictions(server, [heldDairy('ALLERGY')]);
    const result = intake(server, { restrictions: [heldDairy('INTOLERANCE')] });

    expect(await save(result, NONE, result.current.held)).toBe('changed');

    expect([...onServer.values()]).toEqual([heldDairy('ALLERGY')]);
  });

  // Held as a preference, an allergen is not among the answers the step shows.
  it('makes stricter an answer the profile holds that the step did not show', async () => {
    const server = queueing();
    const result = intake(server, { restrictions: [heldDairy('PREFERENCE')] });
    const shown = result.current.held;
    expect(shown?.allergens).toEqual([]);

    await save(result, dairy('INTOLERANCE'), shown);

    expect(restrictionSaves(server)).toEqual([
      [
        {
          severityChange: {
            id: 'r-dairy',
            severity: 'INTOLERANCE',
            expectedSeverity: 'PREFERENCE',
          },
        },
      ],
    ]);
  });

  it.each(['shown', 'saved here'] as const)(
    'leaves a religious diet %s and not touched since as another device set it, and says so',
    async known => {
      const server = queueing().answersFrom(
        UpdateDietaryProfileDocument,
        ({ input: { religiousDiet } }) => ({
          updateDietaryProfile: {
            __typename: 'UpdateDietaryProfilePayload',
            dietaryProfile: {
              id: 'dp-1',
              religiousDiet,
              user: { id: 'user-1', dietaryProfile: { religiousDiet } },
            },
          },
        }),
      );
      const kosher = { ...NONE, religiousDiet: 'KOSHER' } as const;
      const saves = known === 'saved here' ? 1 : 0;
      const result = intake(server, {
        religiousDiet: saves ? null : 'KOSHER',
      });
      const shown = result.current.held;
      if (saves) expect(await save(result, kosher, shown)).toBe('saved');
      await changesElsewhere(profileOf([], 'HALAL'));

      const outcome = await save(result, kosher, shown);

      expect(outcome).toBe('changed');
      expect(server.requestsFor(UpdateDietaryProfileDocument)).toHaveLength(
        saves,
      );
      expect(result.current.held?.religiousDiet).toBe('HALAL');
    },
  );

  it('clears a religious diet only when the step showed it', async () => {
    const server = queueing();
    const result = intake(server, { religiousDiet: 'KOSHER' });

    // Not shown (the profile had not loaded): left alone.
    await save(result, NONE);
    expect(server.requestsFor(UpdateDietaryProfileDocument)).toEqual([]);

    // Shown and deselected: cleared.
    await save(result, NONE, result.current.held);
    expect(server.requestsFor(UpdateDietaryProfileDocument)).toEqual([
      { input: { religiousDiet: null } },
    ]);
  });
});
