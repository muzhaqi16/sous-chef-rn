import { useRef } from 'react';
import type { Diet, Intolerance } from '#domain/diet';
import type {
  RestrictionKind,
  RestrictionSeverity,
} from '#entities/account/domain/dietaryRestriction';
import { generateEntityId } from '#utils/generateEntityId';
import { isLifestyleDiet } from '#domain/dietary';
import {
  replacingDiets,
  type RestrictionChange,
} from '#features/profile/domain/restrictionChange';
import { useDietaryProfile } from '#features/profile/hooks/useDietaryProfile';
import { useRecordOnboardingProgress } from '#features/onboarding/store/onboardingProgressStore';
import type {
  AllergenSeverity,
  DietarySelection,
} from '#features/onboarding/domain/dietarySelection';

interface Wanted {
  kind: RestrictionKind;
  severity: RestrictionSeverity;
}

/** An answer on the profile, as this step last knew it. */
interface Saved {
  id: string;
  severity: RestrictionSeverity;
  diet?: Diet | null;
}

const keyOf = (restriction: {
  diet?: Diet | null;
  intolerance?: Intolerance | null;
  item?: { id: string } | null;
}): string | null => {
  if (restriction.diet) return `diet:${restriction.diet}`;
  if (restriction.intolerance) return `intolerance:${restriction.intolerance}`;
  return restriction.item ? `item:${restriction.item.id}` : null;
};

function wantedOf(selection: DietarySelection): Map<string, Wanted> {
  const wanted = new Map<string, Wanted>();
  for (const { value, severity } of selection.allergens) {
    wanted.set(`intolerance:${value}`, {
      kind: { intolerance: value },
      severity,
    });
  }
  for (const diet of selection.diets) {
    wanted.set(`diet:${diet}`, { kind: { diet }, severity: 'PREFERENCE' });
  }
  for (const food of selection.foods) {
    wanted.set(`item:${food.id}`, {
      kind: { item: food.id },
      severity: food.severity,
    });
  }
  return wanted;
}

const isAllergenSeverity = (
  severity: RestrictionSeverity,
): severity is AllergenSeverity =>
  severity === 'ALLERGY' || severity === 'INTOLERANCE';

/**
 * Saves the dietary step's selection to the user's own profile on Continue:
 * adds only what the profile lacks, and removes what the user deselected of
 * what this step added or showed them. A row the step never showed (a health
 * goal, a constraint, a religious diet) is never touched.
 */
export function useDietaryIntake() {
  const {
    restrictions: heldRestrictions,
    editableProfile,
    updateDietaryProfile,
    saveRestrictions,
  } = useDietaryProfile();
  // Whether this step set the religious diet, so it may clear it again.
  const setReligiousDiet = useRef(false);
  const { recordDietarySaved } = useRecordOnboardingProgress();
  // Keys this step added, with the id and severity sent: only these may be
  // undone. Before the profile exists on the device, no read lists them.
  const addedRef = useRef(new Map<string, Saved>());

  const restrictions = heldRestrictions ?? [];
  /** What the profile already holds that the step shows; null until read. */
  const held: DietarySelection | null = editableProfile
    ? {
        allergens: restrictions.flatMap(({ intolerance, severity }) =>
          intolerance && isAllergenSeverity(severity)
            ? [{ value: intolerance, severity }]
            : [],
        ),
        diets: restrictions.flatMap(({ diet }) =>
          diet && isLifestyleDiet(diet) ? [diet] : [],
        ),
        foods: restrictions.flatMap(({ item, severity }) =>
          item ? [{ id: item.id, name: item.name, severity }] : [],
        ),
        religiousDiet: editableProfile.religiousDiet,
      }
    : null;

  /**
   * Resolves false when a write was refused; what succeeded stays saved.
   * `shown` is what the step showed as already saved: only those, and this
   * step's own adds, may be removed.
   */
  const save = async (
    selection: DietarySelection,
    shown: DietarySelection | null = null,
  ): Promise<boolean> => {
    const wanted = wantedOf(selection);
    const existing = new Map<string, Saved>();
    for (const restriction of restrictions) {
      const key = keyOf(restriction);
      if (key) existing.set(key, restriction);
    }
    const removable = new Map(addedRef.current);
    for (const key of shown ? wantedOf(shown).keys() : []) {
      const row = existing.get(key);
      if (row) removable.set(key, row);
    }

    /** The answer each change is about, by its restriction's id. */
    const keys = new Map<string, string>();
    const undone = [...removable].flatMap(([key, own]): RestrictionChange[] => {
      const severity = wanted.get(key)?.severity;
      if (severity === own.severity) return [];
      const id = existing.get(key)?.id ?? own.id;
      keys.set(id, key);
      return [
        severity ? { type: 'severity', id, severity } : { type: 'remove', id },
      ];
    });
    const addOf = (key: string): RestrictionChange[] => {
      const answer = wanted.get(key);
      if (!answer) return [];
      const id = generateEntityId();
      keys.set(id, key);
      const { kind, severity } = answer;
      return [{ type: 'add', id, restriction: kind, severity }];
    };
    const forget = (id: string) => {
      const key = keys.get(id);
      if (key === undefined) return;
      existing.delete(key);
      addedRef.current.delete(key);
    };

    let ok = true;
    /** Saves the changes; the answers found taken off elsewhere. */
    const saveAll = async (changes: RestrictionChange[]) => {
      const outcomes = await saveRestrictions(changes);
      const gone: string[] = [];
      for (const [at, change] of changes.entries()) {
        const outcome = outcomes[at];
        const key = keys.get(change.id);
        if (key === undefined || outcome === 'failed') {
          ok = false;
          continue;
        }
        if (outcome === 'gone' || change.type === 'remove') {
          forget(change.id);
          if (outcome === 'gone') gone.push(key);
          continue;
        }
        const { id, severity } = change;
        if (change.type === 'add' && change.replaces) forget(change.replaces);
        const diet = wanted.get(key)?.kind.diet;
        addedRef.current.set(key, { id, severity, diet });
      }
      return gone;
    };

    const added = [...wanted.keys()].filter(
      key => !existing.has(key) && !addedRef.current.has(key),
    );
    const gone = await saveAll(
      replacingDiets(
        [...undone, ...added.flatMap(addOf)],
        [...removable].map(([key, { id, diet }]) => ({
          id: existing.get(key)?.id ?? id,
          diet,
        })),
      ),
    );
    // The answer given here holds, so it is added again.
    if (gone.length > 0) await saveAll(gone.flatMap(addOf));

    // Set when chosen; cleared only when the step showed it or set it.
    const religiousNow = editableProfile?.religiousDiet ?? null;
    const mayClear = !!shown?.religiousDiet || setReligiousDiet.current;
    if (
      selection.religiousDiet !== religiousNow &&
      (selection.religiousDiet !== null || mayClear)
    ) {
      if (
        await updateDietaryProfile({ religiousDiet: selection.religiousDiet })
      ) {
        setReligiousDiet.current = selection.religiousDiet !== null;
      } else {
        ok = false;
      }
    }

    recordDietarySaved(
      selection.religiousDiet !== null ||
        [...wanted.keys()].some(
          key => existing.has(key) || addedRef.current.has(key),
        ),
    );
    return ok;
  };

  return { save, held };
}
