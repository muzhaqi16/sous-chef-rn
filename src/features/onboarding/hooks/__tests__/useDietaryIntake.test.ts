import { act } from '@testing-library/react-native';
import { anAccount, type RestrictionSeed } from '#/test-utils/builders/account';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  restrictionSaves,
  restrictionsAnswered,
} from '#/test-utils/builders/restrictions';
import {
  AddDietaryRestrictionDocument,
  BulkUpdateDietaryRestrictionsDocument,
  RemoveDietaryRestrictionDocument,
  UpdateDietaryProfileDocument,
  UpdateDietaryRestrictionDocument,
} from '#operations/user/user.generated';
import { useOnboardingProgressStore } from '#features/onboarding/store/onboardingProgressStore';
import type { DietarySelection } from '#features/onboarding/domain/dietarySelection';
import { useDietaryIntake } from '../useDietaryIntake';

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
  shown: DietarySelection | null = null,
) {
  let ok = false;
  await act(async () => {
    ok = await result.current.save(selection, shown);
  });
  return ok;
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

    const ok = await save(result, {
      allergens: [{ value: 'PEANUT', severity: 'ALLERGY' }],
      diets: ['VEGETARIAN', 'KETO'],
      foods: [{ id: 'bacon', name: 'Bacon', severity: 'PREFERENCE' }],
      religiousDiet: 'HALAL',
    });

    expect(ok).toBe(true);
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

    const ok = await save(result, { ...NONE, diets: ['KETO'] });

    expect(ok).toBe(false);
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

    expect(await save(result, answers)).toBe(false);
    expect(result.current.held).toMatchObject({
      allergens: [{ value: 'PEANUT' }],
      diets: [],
    });

    refuses = false;
    expect(await save(result, answers)).toBe(true);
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

  const dairy = (severity: 'ALLERGY' | 'INTOLERANCE'): DietarySelection => ({
    ...NONE,
    allergens: [{ value: 'DAIRY', severity }],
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
      return save(result, dairy('ALLERGY'), dairy('INTOLERANCE'));
    };

    it('changes on the profile, never taken off', async () => {
      const server = queueing();

      expect(await switched(server)).toBe(true);

      expect(restrictionSaves(server)).toEqual([
        [{ severityChange: { id: 'r-dairy', severity: 'ALLERGY' } }],
      ]);
    });

    it('is added again when another device took it off', async () => {
      const server = queueing().fails(
        UpdateDietaryRestrictionDocument,
        aRefusal('NOT_FOUND'),
      );

      expect(await switched(server)).toBe(true);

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

      expect(await switched(server)).toBe(false);

      expect(restrictionSaves(server)).toHaveLength(1);
    });
  });

  it('clears a religious diet only when the step showed it', async () => {
    const server = queueing();
    const result = intake(server, { religiousDiet: 'KOSHER' });

    // Not shown (the profile had not loaded): left alone.
    await save(result, NONE);
    expect(server.requestsFor(UpdateDietaryProfileDocument)).toEqual([]);

    // Shown and deselected: cleared.
    await save(result, NONE, { ...NONE, religiousDiet: 'KOSHER' });
    expect(server.requestsFor(UpdateDietaryProfileDocument)).toEqual([
      { input: { religiousDiet: null } },
    ]);
  });
});
