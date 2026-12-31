import { act } from '@testing-library/react-native';
import { anAccount, type RestrictionSeed } from '#/test-utils/builders/account';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  AddDietaryRestrictionDocument,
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

const added = (server: EdgeServer) =>
  server.requestsFor(AddDietaryRestrictionDocument).map(({ input }) => input);

const removed = (server: EdgeServer) =>
  server.requestsFor(RemoveDietaryRestrictionDocument);

const changed = (server: EdgeServer) =>
  server.requestsFor(UpdateDietaryRestrictionDocument);

const addedId = (server: EdgeServer, nth = 0): unknown => {
  const input = added(server)[nth];
  return input && typeof input === 'object' && 'id' in input
    ? input.id
    : undefined;
};

beforeEach(() => {
  useOnboardingProgressStore.setState({ dietarySaved: false });
});

describe('useDietaryIntake', () => {
  it('adds each answer with its severity, and the religious diet to the profile', async () => {
    const server = queueing();
    const result = intake(server);

    const ok = await save(result, {
      allergens: [{ value: 'PEANUT', severity: 'ALLERGY' }],
      diets: ['VEGETARIAN', 'KETO'],
      foods: [{ id: 'bacon', name: 'Bacon', severity: 'PREFERENCE' }],
      religiousDiet: 'HALAL',
    });

    expect(ok).toBe(true);
    expect(added(server)).toEqual([
      expect.objectContaining({
        restrictionKind: { intolerance: 'PEANUT' },
        severity: 'ALLERGY',
      }),
      expect.objectContaining({
        restrictionKind: { diet: 'VEGETARIAN' },
        severity: 'PREFERENCE',
      }),
      expect.objectContaining({ restrictionKind: { diet: 'KETO' } }),
      expect.objectContaining({
        restrictionKind: { itemId: 'bacon' },
        severity: 'PREFERENCE',
      }),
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
    expect(added(server)).toEqual([
      expect.objectContaining({
        restrictionKind: { intolerance: 'SESAME' },
        severity: 'ALLERGY',
      }),
    ]);

    await save(result, NONE);

    expect(removed(server)).toEqual([{ input: { id: addedId(server) } }]);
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

    expect(added(server)).toEqual([]);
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
    expect(removed(server)).toEqual([{ input: { id: 'r-veg' } }]);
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

    const id = addedId(server);
    expect(changed(server)).toEqual([
      { input: { id, severity: 'INTOLERANCE' } },
    ]);
    expect(added(server)).toHaveLength(1);
    expect(removed(server)).toEqual([]);

    await save(result, NONE);
    expect(removed(server)).toEqual([{ input: { id } }]);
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

      expect(changed(server)).toEqual([
        { input: { id: 'r-dairy', severity: 'ALLERGY' } },
      ]);
      expect(removed(server)).toEqual([]);
      expect(added(server)).toEqual([]);
    });

    it('is added again when another device took it off', async () => {
      const server = queueing().fails(
        UpdateDietaryRestrictionDocument,
        aRefusal('NOT_FOUND'),
      );

      expect(await switched(server)).toBe(true);

      expect(added(server)).toMatchObject([
        { restrictionKind: { intolerance: 'DAIRY' }, severity: 'ALLERGY' },
      ]);
    });

    it('is reported when the change is refused', async () => {
      const server = queueing().fails(
        UpdateDietaryRestrictionDocument,
        aRefusal('FORBIDDEN'),
      );

      expect(await switched(server)).toBe(false);

      expect(added(server)).toEqual([]);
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
