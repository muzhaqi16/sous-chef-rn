import { useRef } from 'react';
import type { Diet, Intolerance } from '#domain/diet';
import type {
  RestrictionKind,
  RestrictionSeverity,
} from '#entities/account/domain/dietaryRestriction';
import { generateEntityId } from '#utils/generateEntityId';
import { isLifestyleDiet } from '#domain/dietary';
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
    addDietaryRestriction,
    changeRestrictionSeverity,
    removeDietaryRestriction,
  } = useDietaryProfile();
  // Whether this step set the religious diet, so it may clear it again.
  const setReligiousDiet = useRef(false);
  const { recordDietarySaved } = useRecordOnboardingProgress();
  // Keys this step added, with the id and severity sent: only these may be
  // undone. Before the profile exists on the device, no read lists them.
  const addedRef = useRef(
    new Map<string, { id: string; severity: RestrictionSeverity }>(),
  );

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
    const existing = new Map<
      string,
      { id: string; severity: RestrictionSeverity }
    >();
    for (const restriction of restrictions) {
      const key = keyOf(restriction);
      if (key) existing.set(key, restriction);
    }
    const removable = new Map(addedRef.current);
    for (const key of shown ? wantedOf(shown).keys() : []) {
      const row = existing.get(key);
      if (row) removable.set(key, row);
    }

    let ok = true;
    for (const [key, own] of removable) {
      const severity = wanted.get(key)?.severity;
      if (severity === own.severity) continue;
      const id = existing.get(key)?.id ?? own.id;
      if (severity) {
        const change = await changeRestrictionSeverity(id, severity);
        if (change === 'saved') {
          addedRef.current.set(key, { id, severity });
          continue;
        }
        if (change === 'failed') {
          ok = false;
          continue;
        }
        // Taken off elsewhere: the answer given here adds it again below.
      } else if (!(await removeDietaryRestriction(id))) {
        ok = false;
        continue;
      }
      existing.delete(key);
      addedRef.current.delete(key);
    }

    for (const [key, entry] of wanted) {
      if (existing.has(key) || addedRef.current.has(key)) continue;
      const id = generateEntityId();
      const added = await addDietaryRestriction(entry.kind, entry.severity, {
        id,
      });
      if (added) {
        addedRef.current.set(key, { id, severity: entry.severity });
      } else {
        ok = false;
      }
    }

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
