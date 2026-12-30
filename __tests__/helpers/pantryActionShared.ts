import { UnitType } from '#graphql/generated/schemaTypes';
import { shownStock } from '#entities/pantryItem/domain/stockDisplay';
import type { PantryActionSharedState } from '#features/pantry/types';

const CUP = { symbol: 'cup' };
const PIECE = { id: 'pc', symbol: 'pc' };
const DOZEN = {
  id: 'doz',
  symbol: 'doz',
  type: UnitType.Count,
  hasStandardCountFactor: true,
  baseUnitId: 'pc',
  conversionFactor: 12,
  commonFractions: [1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4],
};

/** A pantry action's shared state with the tracking unit (cups) selected. */
export function pantryActionShared(
  trackingQuantity: number,
  overrides: Partial<PantryActionSharedState> = {},
): PantryActionSharedState {
  const state: PantryActionSharedState = {
    selectedUnitInfo: null,
    setSelectedUnitInfo: jest.fn(),
    trackingQuantity,
    trackingUnit: CUP,
    trackingUnitId: 'u1',
    displayAsFractionOf: () => true,
    activeUnit: CUP,
    activeUnitId: 'u1',
    activeUnitInfo: {
      type: 'VOLUME',
      step: 0.125,
      isDisplayedAsFraction: true,
      isContainer: false,
    },
    isConvertedUnit: false,
    exactFactor: 1,
    ownFactor: 1,
    isOneSize: true,
    leftAfter: drawn => ({
      quantity: state.trackingQuantity - drawn,
      unit: state.trackingUnit,
      isDisplayedAsFraction: state.displayAsFractionOf(state.trackingUnitId),
    }),
    leftAtShare: share => state.leftAfter((1 - share) * state.trackingQuantity),
    convertHere: () => null,
    packagesOfNetWeight: () => null,
    pantryItemId: 'pi1',
    defaultUnit: null,
    defaultUnitIncrement: null,
    availableInSelectedUnit: null,
    availableLoading: false,
    estimate: null,
    wholeOne: null,
    onEnterSize: null,
    remainingNetWeight: null,
    netWeightUnit: undefined,
    netWeightUnitId: undefined,
    isDualTracked: false,
    portionUnitId: null,
    openPackage: null,
    isPackaged: false,
    ...overrides,
  };
  return state;
}

/**
 * The same, on a stack of eggs counted in whole pieces and shown in dozens,
 * with `unit` selected.
 */
export function eggsShared(
  pieces: number,
  unit: 'pc' | 'doz',
): PantryActionSharedState {
  return pantryActionShared(pieces, {
    trackingUnit: PIECE,
    trackingUnitId: 'pc',
    displayAsFractionOf: () => false,
    activeUnit: unit === 'doz' ? DOZEN : PIECE,
    activeUnitId: unit,
    isConvertedUnit: unit === 'doz',
    exactFactor: unit === 'doz' ? 12 : 1,
    ownFactor: unit === 'doz' ? 12 : 1,
    wholeOne: unit === 'doz' ? 1 / 12 : 1,
    leftAfter: drawn => {
      const shown = shownStock(pieces - drawn, PIECE, DOZEN);
      return {
        quantity: shown.quantity,
        unit: shown.unit,
        isDisplayedAsFraction: shown.unit === PIECE ? false : null,
      };
    },
  });
}
