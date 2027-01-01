import { useEffect, useRef } from 'react';
import type { ReligiousDiet } from '#entities/account/domain/account';
import type { RestrictionSeverity } from '#entities/account/domain/dietaryRestriction';
import { generateEntityId } from '#utils/generateEntityId';
import { isLifestyleDiet } from '#domain/dietary';
import {
  replacingDiets,
  type RestrictionChange,
} from '#features/profile/domain/restrictionChange';
import { useDietaryProfile } from '#features/profile/hooks/useDietaryProfile';
import { useRecordOnboardingProgress } from '#features/onboarding/store/onboardingProgressStore';
import {
  addOf,
  answerKeyOf,
  answersChanged,
  answersOf,
  avoidedIn,
  type SavedAnswer,
} from '#features/profile/domain/dietaryAnswers';
import {
  isHeldOtherwise,
  type AllergenSeverity,
  type DietarySelection,
  type HeldAnswers,
} from '#features/onboarding/domain/dietarySelection';

const isAllergenSeverity = (
  severity: RestrictionSeverity,
): severity is AllergenSeverity =>
  severity === 'ALLERGY' || severity === 'INTOLERANCE';

/**
 * How a save went. `changed`: an answer was changed elsewhere since the step
 * showed it, so it stands as it is; `held` is the latest, and what the step
 * shows is to be taken from it again.
 */
export type IntakeOutcome = 'saved' | 'changed' | 'failed';

/** What this step's own saves left of its answers. */
interface OwnSaves {
  /** Null for an answer taken off. */
  readonly answers: Map<string, SavedAnswer | null>;
  religiousDiet?: ReligiousDiet | null;
}

const noSaves = (): OwnSaves => ({ answers: new Map() });

/**
 * Saves the dietary step's selection to the user's own profile on Continue:
 * adds what it lacks, and changes or removes only what the person changed of what
 * this step added or showed them, never a health goal or a religious diet.
 */
export function useDietaryIntake() {
  const {
    restrictions: heldRestrictions,
    editableProfile,
    updateDietaryProfile,
    saveRestrictions,
  } = useDietaryProfile();
  const { recordDietarySaved } = useRecordOnboardingProgress();
  // Before the profile exists on the device, no read lists what was saved.
  const ownSaves = useRef(noSaves());
  // Each restriction, by id, and religious diet the profile has listed since
  // the step opened: only one of those, missing now, was taken off elsewhere.
  const everListed = useRef(new Set<string>());
  const religiousDietHeld = editableProfile?.religiousDiet;
  useEffect(() => {
    heldRestrictions?.forEach(({ id }) => everListed.current.add(id));
    if (religiousDietHeld) everListed.current.add(religiousDietHeld);
  }, [heldRestrictions, religiousDietHeld]);

  const restrictions = heldRestrictions ?? [];
  const heldBy = (
    isShown: (row: (typeof restrictions)[number]) => boolean,
  ): Map<string, SavedAnswer> =>
    new Map(
      restrictions.filter(isShown).flatMap((row): [string, SavedAnswer][] => {
        const key = answerKeyOf(row);
        return key ? [[key, row]] : [];
      }),
    );
  /** What the profile already holds that the step shows; null until read. */
  const held: HeldAnswers | null = editableProfile
    ? {
        allergens: avoidedIn(restrictions).allergens.flatMap(
          ({ value, severity }) =>
            isAllergenSeverity(severity) ? [{ value, severity }] : [],
        ),
        diets: restrictions.flatMap(({ diet }) =>
          diet && isLifestyleDiet(diet) ? [diet] : [],
        ),
        foods: avoidedIn(restrictions).foods,
        religiousDiet: editableProfile.religiousDiet,
        saved: heldBy(
          ({ diet, intolerance, severity }) =>
            (!intolerance || isAllergenSeverity(severity)) &&
            (!diet || isLifestyleDiet(diet)),
        ),
      }
    : null;

  /**
   * Saves what the person changed; what succeeded stays saved. `shown` is what
   * the step showed as already saved: with this step's own saves, what the
   * selection is compared with, never what the profile has come to hold since.
   */
  const save = async (
    selection: DietarySelection,
    shown: HeldAnswers | null = null,
  ): Promise<IntakeOutcome> => {
    const own = ownSaves.current;
    const given = answersOf(selection);
    const existing = heldBy(() => true);
    const known = new Map<string, SavedAnswer>(shown?.saved);
    for (const [key, answer] of own.answers) {
      if (answer) known.set(key, answer);
      else known.delete(key);
    }

    const refusals = new Set<'changed' | 'failed'>();
    const listed = new Map(
      [...known].filter(
        ([key, { id }]) => existing.has(key) || everListed.current.has(id),
      ),
    );
    if (heldRestrictions && isHeldOtherwise(given, listed, existing)) {
      refusals.add('changed');
    }
    /** Saves the changes; the answers found taken off elsewhere. */
    const saveAll = async (planned: ReadonlyMap<string, RestrictionChange>) => {
      const keys = new Map([...planned].map(([key, { id }]) => [id, key]));
      const changes = replacingDiets(
        [...planned.values()],
        [
          ...[...planned].map(([key, { id }]) => ({
            id,
            diet: known.get(key)?.diet,
          })),
          ...restrictions,
        ],
      );
      const outcomes = await saveRestrictions(changes);
      const gone: string[] = [];
      for (const [at, change] of changes.entries()) {
        const outcome = outcomes[at] ?? 'failed';
        const key = keys.get(change.id);
        if (key === undefined) continue;
        if (outcome === 'changed' || outcome === 'failed') {
          refusals.add(outcome);
          continue;
        }
        if (outcome === 'gone') gone.push(key);
        if (outcome === 'gone' || change.type === 'remove') {
          own.answers.set(key, null);
          continue;
        }
        const { id, severity } = change;
        const replaced =
          change.type === 'add' && change.replaces
            ? keys.get(change.replaces.id)
            : undefined;
        if (replaced) own.answers.set(replaced, null);
        own.answers.set(key, { id, severity, diet: given.get(key)?.kind.diet });
      }
      return gone;
    };

    const gone = await saveAll(
      answersChanged(given, known, existing, generateEntityId),
    );
    // The answer given here holds, so it is added again.
    if (gone.length > 0) {
      await saveAll(
        new Map(
          gone.flatMap((key): [string, RestrictionChange][] => {
            const answer = given.get(key);
            return answer ? [[key, addOf(answer, generateEntityId())]] : [];
          }),
        ),
      );
    }

    const { religiousDiet } = selection;
    const religiousKnown =
      own.religiousDiet !== undefined
        ? own.religiousDiet
        : shown?.religiousDiet ?? null;
    if (religiousDiet !== religiousKnown) {
      const stands =
        religiousDiet === (editableProfile?.religiousDiet ?? null) ||
        (await updateDietaryProfile({ religiousDiet }));
      if (stands) own.religiousDiet = religiousDiet;
      else refusals.add('failed');
    } else if (
      religiousDiet !== null &&
      everListed.current.has(religiousDiet) &&
      editableProfile &&
      editableProfile.religiousDiet !== religiousDiet
    ) {
      refusals.add('changed');
    }

    recordDietarySaved(
      religiousDiet !== null ||
        [...given.keys()].some(key => {
          const left = own.answers.get(key);
          return left === undefined ? existing.has(key) : left !== null;
        }),
    );
    if (refusals.has('failed')) return 'failed';
    if (!refusals.has('changed')) return 'saved';
    ownSaves.current = noSaves();
    return 'changed';
  };

  return { save, held };
}
