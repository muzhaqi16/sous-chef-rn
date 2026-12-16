import { useLazyQuery } from '@apollo/client/react';
import type { UnitType } from '#domain/measure';
import { GetUnitBySymbolDocument } from '#operations/item/unit.generated';
import type { Unit } from '#domain/reference';
import { useUnitIndex, useUnits } from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';
import { useIsApiUnavailable } from '#store/useAppStore';
import { unitLabel, unitWords } from '#utils/formatQuantity';

/** A unit a typed text names, as the field shows and checks it. */
export interface ResolvedUnit {
  id: string;
  /** Canonical, for checks; `label` is what the field shows. */
  symbol: string;
  label: string;
  /** Null where the unit came from the API with no kind. */
  type: UnitType | null;
}

// The API's spelling rule (`normalizeUnitSpelling`): lower case, no periods,
// one space between words, so "Fl. Oz." names the unit `unitBySymbol` gives it.
const spellingOf = (text: string) =>
  text.toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim();

// The app's language beside the canonical labels, so a unit typed in either
// resolves; the result still carries the canonical `symbol`.
const labelsOf = (unit: Unit) => unitWords(unit).map(spellingOf);

// One letter added, dropped or changed.
function withinOneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let edits = 0;
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
      continue;
    }
    edits += 1;
    if (edits > 1) return false;
    if (a.length > b.length) i += 1;
    else if (a.length < b.length) j += 1;
    else {
      i += 1;
      j += 1;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

// So long before a typed name may carry a typo: `cartoon` is carton, `lbs` is
// only a plural.
const TYPO_TOLERANT_LENGTH = 4;

// "lbs" and "cups" name what "lb" and "cup" do; a longer name may carry one
// typo, when only one unit is that close.
const heldUnitNamed = (units: readonly Unit[], typed: string) => {
  const text = spellingOf(typed);
  const singular = text.endsWith('s') ? text.slice(0, -1) : null;
  const exact =
    units.find(unit => labelsOf(unit).includes(text)) ??
    (singular
      ? units.find(unit => labelsOf(unit).includes(singular))
      : undefined);
  if (exact || text.length < TYPO_TOLERANT_LENGTH) return exact;
  const near = units.filter(unit =>
    labelsOf(unit).some(label => withinOneEdit(label, text)),
  );
  return near.length === 1 ? near[0] : undefined;
};

/**
 * The unit a typed text names among those the device holds: no API, so a
 * field answers as its text is typed.
 */
export function useHeldUnitResolver() {
  const heldUnits = useUnits() ?? [];
  const unitIndex = useUnitIndex();

  /** The unit a typed text names among those the device holds, at once. */
  const heldUnitFor = (unitText: string): ResolvedUnit | null => {
    const typed = unitText.trim();
    const held = typed ? heldUnitNamed(heldUnits, typed) : undefined;
    return held
      ? {
          id: held.id,
          symbol: held.symbol,
          label: unitLabel(held),
          type: held.type,
        }
      : null;
  };

  /**
   * What a unit field holds once its text changes: the unit picked, else the
   * held unit the text names, else none. A keystroke drops the pick.
   */
  const pickedOrHeld = (
    picked: string | null,
    pickedType: UnitType | null | undefined,
    text: string,
  ): { id: string | null; type: UnitType | null } => {
    const held = picked ? null : heldUnitFor(text);
    return {
      id: picked ?? held?.id ?? null,
      type: pickedType ?? held?.type ?? null,
    };
  };

  /** The device's unit a field holds: the one picked, else the one its text names. */
  const unitNamedBy = (picked: string | null, text: string) => {
    const id = picked ?? heldUnitFor(text)?.id;
    return id === undefined ? undefined : unitIndex.get(id);
  };

  return { heldUnitFor, pickedOrHeld, unitNamedBy };
}

/**
 * The unit a typed text names: from the units held on the device first, from
 * the API only when they hold none and it can be reached.
 */
export function useResolveUnit() {
  const { heldUnitFor } = useHeldUnitResolver();
  const units = useUnitIndex();
  const isOffline = useIsApiUnavailable();
  const [unitQuery] = useLazyQuery(GetUnitBySymbolDocument, {
    fetchPolicy: 'cache-first',
    refetchOn: false,
  });

  const resolveUnit = async (
    unitText: string,
  ): Promise<ResolvedUnit | null> => {
    const typed = unitText.trim();
    if (!typed) return null;
    const held = heldUnitFor(typed);
    if (held) return held;
    if (isOffline) return null;
    const result = await unitQuery({ variables: { symbol: typed } });
    const unit = heldEntry(units, result.data?.unitBySymbol);
    return unit
      ? {
          id: unit.id,
          symbol: unit.symbol,
          label: unitLabel(unit),
          type: unit.type,
        }
      : null;
  };

  const resolveUnitId = async (
    currentUnitId: string | null,
    unitText: string,
  ): Promise<string | null> =>
    currentUnitId ?? (await resolveUnit(unitText))?.id ?? null;

  /**
   * The unit a field takes before its form validates: the one its text names
   * where nothing is picked, or the pick its text names, so the text then
   * reads as that unit. Null leaves the field as it is.
   */
  const unitToAdopt = async (
    text: string,
    pickedId: string | null,
  ): Promise<ResolvedUnit | null> => {
    if (!text.trim()) return null;
    if (!pickedId) return resolveUnit(text);
    const held = heldUnitFor(text);
    return held?.id === pickedId ? held : null;
  };

  return { heldUnitFor, unitToAdopt, resolveUnitId };
}
