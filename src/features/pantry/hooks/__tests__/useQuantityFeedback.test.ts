import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  eggsShared,
  pantryActionShared,
} from '#/test-utils/pantryActionShared';
import { QuantityConversionDocument } from '#operations/item/conversions.generated';
import { useQuantityFeedback } from '../useQuantityFeedback';
import type { PantryActionSharedState } from '#features/pantry/types';

const read = ({
  remaining,
  available,
}: ReturnType<typeof useQuantityFeedback>) => ({
  remaining: remaining && `${remaining.quantity} ${remaining.unit.symbol}`,
  available: available && `${available.quantity} ${available.unit.symbol}`,
});

const feedback = (
  input: number | null,
  shared: ReturnType<typeof pantryActionShared>,
) =>
  read(
    renderHookOnDevice(() => useQuantityFeedback(input, shared)).result.current,
  );

/** The feedback once the server has converted the amount to `converted`. */
const convertedFeedback = async (
  input: number,
  shared: ReturnType<typeof pantryActionShared>,
  converted: number,
) => {
  const server = new EdgeServer().answers(QuantityConversionDocument, {
    quantityConversion: { value: converted },
  });
  const { result } = renderHookOnDevice(
    () => useQuantityFeedback(input, shared),
    { link: server.link },
  );
  await server.answered(QuantityConversionDocument);
  return read(result.current);
};

describe('useQuantityFeedback', () => {
  it('says what an amount converts to only where every package agrees', () => {
    const typedInPieces = (isSizeKnown: boolean) =>
      renderHookOnDevice(() =>
        useQuantityFeedback(
          6,
          pantryActionShared(2, {
            activeUnit: { symbol: 'pc' },
            activeUnitId: 'pc',
            isConvertedUnit: true,
            exactFactor: null,
            ownFactor: null,
            convertHere: ({ quantity }) => quantity / 12,
            isSizeKnown,
          }),
        ),
      ).result.current.conversion.previewText;

    expect(typedInPieces(true)).toContain('cup');
    expect(typedInPieces(false)).toBeNull();
  });

  it('subtracts in the tracking unit', () => {
    expect(feedback(0.5, pantryActionShared(2))).toEqual({
      remaining: '1.5 cup',
      available: '2 cup',
    });
  });

  describe('on a stack of pieces shown in dozens', () => {
    it('reads what is left in pieces when it is no common fraction of a dozen', () => {
      expect(feedback(25, eggsShared(36, 'pc'))).toEqual({
        remaining: '11 pc',
        available: '3 doz',
      });
    });

    it('reads what is left in dozens when it is a common fraction of one', () => {
      expect(feedback(4, eggsShared(36, 'pc')).remaining).toBe(
        `${32 / 12} doz`,
      );
    });

    it('reads an amount typed in dozens by the pieces it names', () => {
      expect(feedback(1, eggsShared(36, 'doz')).remaining).toBe('2 doz');
      // ⅓ doz typed to three decimals is 4 eggs, as the server reads it.
      expect(feedback(0.333, eggsShared(36, 'doz')).remaining).toBe(
        `${32 / 12} doz`,
      );
      expect(feedback(2 + 1 / 12, eggsShared(36, 'doz')).remaining).toBe(
        '11 pc',
      );
    });

    it('reads the whole stock typed in dozens as none left', () => {
      expect(feedback(0.917, eggsShared(11, 'doz')).remaining).toBe('0 pc');
    });

    it('goes below zero past the stock, against what is available', () => {
      expect(feedback(1, eggsShared(11, 'doz'))).toEqual({
        remaining: '-1 pc',
        available: '11 pc',
      });
    });
  });

  describe('on a pack of 10 cans that states 2000 mL', () => {
    const PACK_ML = 2000;
    const pack = (packagesOfNetWeight: (ml: number) => number | null) =>
      pantryActionShared(1, {
        activeUnit: { symbol: 'can' },
        activeUnitId: 'can',
        isConvertedUnit: true,
        exactFactor: null,
        ownFactor: null,
        isDualTracked: true,
        remainingNetWeight: PACK_ML,
        netWeightUnit: { symbol: 'mL' },
        netWeightUnitId: 'ml',
        packagesOfNetWeight,
        // The row reads an opened pack by the can.
        leftAfter: drawn => ({
          quantity: Math.round((1 - drawn) * 10 * 1000) / 1000,
          unit: { symbol: 'cans' },
          isDisplayedAsFraction: null,
        }),
      });

    it('reads what a can leaves by the can, as the row will', async () => {
      const shown = await convertedFeedback(
        1,
        pack(ml => ml / PACK_ML),
        200,
      );
      expect(shown.remaining).toBe('9 cans');
    });

    it('stays in the net-weight unit with no package size to count by', async () => {
      const shown = await convertedFeedback(
        1,
        pack(() => null),
        200,
      );
      expect(shown.remaining).toBe('1800 mL');
    });
  });

  // One 64 fl oz carton, opened: 0.625 of it held, 40 fl oz inside.
  describe('on an opened carton typed in the fl oz it holds', () => {
    const CARTON_FL_OZ = 64;
    const carton = (overrides: Partial<PantryActionSharedState>) =>
      pantryActionShared(1, {
        trackingUnit: { symbol: 'carton' },
        trackingUnitId: 'carton',
        activeUnit: { symbol: 'fl oz' },
        activeUnitId: 'floz',
        exactFactor: null,
        ownFactor: null,
        isDualTracked: true,
        remainingNetWeight: 40,
        netWeightUnit: { symbol: 'fl oz' },
        netWeightUnitId: 'floz',
        availableInSelectedUnit: 40,
        packagesOfNetWeight: flOz => flOz / CARTON_FL_OZ,
        leftAtShare: share => ({
          quantity: 40 * share,
          unit: { symbol: 'fl oz' },
          isDisplayedAsFraction: null,
        }),
        ...overrides,
      });

    it('draws what was typed, with the unit picked from the list', () => {
      expect(feedback(1, carton({ isConvertedUnit: true }))).toEqual({
        remaining: '39 fl oz',
        available: '40 fl oz',
      });
    });

    it('draws what was typed with no unit list to pick from', () => {
      expect(feedback(8, carton({ isConvertedUnit: false }))).toEqual({
        remaining: '32 fl oz',
        available: '40 fl oz',
      });
    });
  });
});
