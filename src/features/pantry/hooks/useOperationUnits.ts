import { useTranslation } from '#i18n';
import type { Translate } from '#i18n/types';
import type { Amount, UnitType } from '#domain/measure';
import type {
  EstimatedUnit,
  RankedUnit,
} from '#entities/pantryItem/domain/pantryItem';
import { countFactorOver } from '#entities/pantryItem/domain/stockDisplay';
import { useStackUnits } from '#entities/pantryItem/pantryItemData';
import type { PickableUnit } from '#features/pantry/types';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import type { UnitLabelSource } from '#utils/formatQuantity';

export enum PantryOperation {
  Consume = 'CONSUME',
  Waste = 'WASTE',
  Restock = 'RESTOCK',
}

/** What this hook selects, and exactly what `UnitPicker` accepts. */
export type SelectedUnitInfo = PickableUnit;

export interface RankedUnitInfo {
  unitId: string;
  unit: UnitLabelSource;
  unitType: UnitType;
  isTrackingUnit: boolean;
  rank: number;
  defaultIncrement: number | null;
  commonFractions: readonly number[] | null;
  isWholeContainer: boolean;
  isDisplayedAsFraction: boolean;
  /** 12 for a dozen of the pieces the stack counts in; null for any other unit. */
  countFactor: number | null;
  /** About what one takes of the stack, where only an estimate says; else null. */
  estimate: Amount | null;
}

export interface RankedUnitGroup {
  type: UnitType;
  label: string;
  units: RankedUnitInfo[];
}

interface UseOperationUnitsOptions {
  pantryItemId: string | undefined;
  trackingUnitId: string | undefined;
  trackingUnitType: UnitType | undefined;
  /** The unit the household uses the stack in: a use opens on it. */
  consumeUnitId?: string | null;
  operation: PantryOperation;
}

interface UseOperationUnitsResult {
  groups: RankedUnitGroup[];
  allUnits: RankedUnitInfo[];
  defaultUnit: SelectedUnitInfo | null;
  defaultIncrement: number | null;
  defaultCommonFractions: readonly number[] | null;
  loading: boolean;
}

const TYPE_ORDER: readonly UnitType[] = [
  'VOLUME',
  'WEIGHT',
  'COUNT',
  'LENGTH',
  'AREA',
  'TIME',
];

function toRankedUnitInfo(
  ru: RankedUnit,
  trackingUnitId: string | undefined,
): RankedUnitInfo {
  return {
    unitId: ru.unit.id,
    unit: ru.unit,
    unitType: ru.unit.type,
    isTrackingUnit: ru.unit.id === trackingUnitId,
    rank: ru.rank,
    defaultIncrement: ru.defaultIncrement,
    commonFractions: ru.commonFractions,
    isWholeContainer: ru.isWholeContainer,
    isDisplayedAsFraction: ru.unit.isDisplayedAsFraction,
    countFactor: countFactorOver(ru.unit, trackingUnitId),
    estimate: null,
  };
}

/** A measure only an estimate reaches, ranked `rank` of them. */
const toEstimatedUnitInfo = (
  { unit, takes }: EstimatedUnit,
  rank: number,
  trackingUnitId: string | undefined,
): RankedUnitInfo => ({
  ...toRankedUnitInfo(
    {
      unit,
      rank,
      defaultIncrement: null,
      commonFractions: unit.commonFractions,
      isWholeContainer: false,
    },
    trackingUnitId,
  ),
  estimate: takes,
});

function buildGroups(
  units: RankedUnitInfo[],
  trackingUnitType: UnitType | undefined,
  translate: Translate<'pantry'>,
): RankedUnitGroup[] {
  const byType = new Map<UnitType, RankedUnitInfo[]>();
  for (const unit of units) {
    const existing = byType.get(unit.unitType);
    if (existing) {
      existing.push(unit);
    } else {
      byType.set(unit.unitType, [unit]);
    }
  }

  // Tracking unit's type first, then the standard order
  const orderedTypes: UnitType[] = [];
  if (trackingUnitType && byType.has(trackingUnitType)) {
    orderedTypes.push(trackingUnitType);
  }
  for (const orderedType of TYPE_ORDER) {
    if (byType.has(orderedType) && !orderedTypes.includes(orderedType)) {
      orderedTypes.push(orderedType);
    }
  }

  return orderedTypes.flatMap(type => {
    // Units arrive pre-sorted by rank from the API — preserve that order
    const typeUnits = byType.get(type);
    return typeUnits
      ? [{ type, label: translate(`unitType.${type}`), units: typeUnits }]
      : [];
  });
}

function toSelectedUnitInfo(unit: RankedUnitInfo): SelectedUnitInfo {
  return {
    unitId: unit.unitId,
    unit: unit.unit,
    unitType: unit.unitType,
    isTrackingUnit: unit.isTrackingUnit,
  };
}

export function useOperationUnits({
  pantryItemId,
  trackingUnitId,
  trackingUnitType,
  consumeUnitId,
  operation,
}: UseOperationUnitsOptions): UseOperationUnitsResult {
  const { t } = useTranslation('pantry');
  const isConsumption =
    operation === PantryOperation.Consume ||
    operation === PantryOperation.Waste;

  const units = useStackUnits(pantryItemId ?? null, useReadingSystem());
  const rawUnits = units ? (isConsumption ? units.use : units.restock) : [];
  const loading = pantryItemId !== undefined && units === null;

  // The stack's list is the eligibility: every unit on it is accepted.
  const converting = rawUnits.map(ru => toRankedUnitInfo(ru, trackingUnitId));
  const estimated = (isConsumption && units ? units.estimated : []).map(
    (unit, index) => toEstimatedUnitInfo(unit, index, trackingUnitId),
  );
  const allUnits = [...converting, ...estimated];
  const groups = [
    ...buildGroups(converting, trackingUnitType, t),
    ...buildGroups(estimated, trackingUnitType, t),
  ];

  // Sheets open on the server's first rank, never on an estimate. A use opens
  // on its last unit, an estimated one included, which the server never ranks.
  const [firstRanked] = [...converting].sort((a, b) => a.rank - b.rank);
  const lastUsed =
    operation === PantryOperation.Consume
      ? allUnits.find(unit => unit.unitId === consumeUnitId)
      : undefined;
  const defaultRankedUnit = lastUsed ?? firstRanked ?? null;
  const defaultUnit = defaultRankedUnit
    ? toSelectedUnitInfo(defaultRankedUnit)
    : null;

  return {
    groups,
    allUnits,
    defaultUnit,
    defaultIncrement: defaultRankedUnit?.defaultIncrement ?? null,
    defaultCommonFractions: defaultRankedUnit?.commonFractions ?? null,
    loading,
  };
}
