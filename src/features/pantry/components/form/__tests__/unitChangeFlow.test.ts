import type { Seen } from '#domain/seen';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { seedDevice } from '#/test-utils/builders/seed';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import type { AlertButton } from '#platform/presenters';
import type {
  ChangeOutcome,
  PreviewOutcome,
  PreviewUnit,
  UnitChangePreview,
  UnitChangeRequest,
} from '#features/pantry/domain/unitChange';
import {
  runUnitChange,
  type UnitChangeDeps,
  type UnitChangeTarget,
} from '../unitChangeFlow';

const mockAlert = jest.mocked(alertService.alert);

const unit = (
  id: string,
  symbol: string,
  isDisplayedAsFraction = true,
): PreviewUnit => ({
  id,
  symbol,
  isDisplayedAsFraction,
});

const PC = unit('u-pc', 'pc');
const DOZ = unit('u-doz', 'doz', false);
const LB = unit('u-lb', 'lb');

/** 1 egg converted into dozens: the route the server takes with no resolution. */
const converted = (
  over: Partial<UnitChangePreview> = {},
): UnitChangePreview => ({
  method: 'CONVERSION',
  isExact: true,
  willIgnoreQuantity: false,
  fromUnit: PC,
  toUnit: DOZ,
  quantityBefore: 1,
  quantityAfter: 1 / 12,
  heldQuantityAfter: 1 / 12,
  batches: [],
  minQuantityAfter: null,
  restockQuantityAfter: null,
  willDropNetWeight: false,
  willDropPortions: false,
  willDropThresholds: false,
  conflictingPantryItemId: null,
  displayAmountAfter: null,
  refusal: null,
  ...over,
});

/** The same stack set to the form's amount in the new unit. */
const setTo = (
  quantity: number,
  over: Partial<UnitChangePreview> = {},
): UnitChangePreview =>
  converted({
    method: 'RECOUNT',
    isExact: null,
    quantityAfter: quantity,
    ...over,
  });

/** The server's refusal of `field`; an approximate route needs a resolution. */
const refusal = (
  field: string,
  needsResolution = false,
): NonNullable<UnitChangePreview['refusal']> => ({
  code: needsResolution ? 'UNIT_CHANGE_NEEDS_RESOLUTION' : 'VALIDATION_FAILED',
  field,
  needsResolution,
});

/** The stack as a preview read it at `version`, which its change locks on. */
const seenAt = (version: number): Seen => {
  const seen = { kind: 'Seen' as const, version };
  return seen;
};

/** Makes a change, with what the preview it was confirmed from read. */
const change = jest.fn<Promise<ChangeOutcome>, [UnitChangeRequest, Seen]>();

/** A preview the server read at `version`, the lock its change goes with. */
const ready = (preview: UnitChangePreview, version = 3): PreviewOutcome => ({
  status: 'ready',
  preview,
  seen: seenAt(version),
});

/**
 * Answers a recount preview with `set`, and each other preview with the next
 * of `convert` (the last one repeating).
 */
function deps(
  convert: PreviewOutcome | PreviewOutcome[],
  set: PreviewOutcome = ready(setTo(1)),
) {
  const queue = Array.isArray(convert) ? [...convert] : [convert];
  const preview = jest.fn((request: UnitChangeRequest) => {
    if (request.resolution === 'RECOUNT') {
      return Promise.resolve(set);
    }
    const next = queue.length > 1 ? queue.shift() : queue[0];
    if (!next) throw new Error('No preview queued');
    return Promise.resolve(next);
  });
  return {
    preview,
    change,
    reportFieldError: jest.fn(),
  } satisfies UnitChangeDeps;
}

const EGGS: UnitChangeTarget = { unitId: 'u-doz', amount: 1 };

/** Answers the next alert by pressing the button whose label starts with `label`. */
function pressNext(label: string) {
  mockAlert.mockImplementationOnce((_title, _message, buttons) => {
    const button = (buttons ?? []).find((b: AlertButton) =>
      b.text.startsWith(label),
    );
    if (!button) throw new Error(`No "${label}" button`);
    button.onPress?.();
  });
}

const alertMessage = (call = 0) => mockAlert.mock.calls[call]?.[1];
const alertLabels = (call = 0) =>
  (mockAlert.mock.calls[call]?.[2] ?? []).map((b: AlertButton) => b.text);

beforeEach(() => {
  jest.clearAllMocks();
  change.mockReset().mockResolvedValue({ status: 'changed' });
});

describe('runUnitChange', () => {
  describe('where the conversion changes the amount: 1 pc into dozens', () => {
    it('asks whether it is 1 doz or 1 pc converted', async () => {
      const d = deps(ready(converted()));
      pressNext('Cancel');

      await runUnitChange(d, EGGS);

      expect(alertMessage()).toBe('Is it 1 doz, or should 1 pc be converted?');
      expect(alertLabels()).toEqual([
        'Set to 1 doz',
        'Convert to 0.083 doz',
        'Cancel',
      ]);
    });

    it('sets the stock to the amount in the form', async () => {
      const d = deps(ready(converted()));
      pressNext('Set to');

      await expect(runUnitChange(d, EGGS)).resolves.toBe(true);

      expect(change).toHaveBeenCalledWith(
        { unitId: 'u-doz', resolution: 'RECOUNT', quantity: 1 },
        seenAt(3),
        expect.anything(),
      );
    });

    it('converts the stock', async () => {
      const d = deps(ready(converted()));
      pressNext('Convert to');

      await runUnitChange(d, EGGS);

      expect(change).toHaveBeenCalledWith(
        { unitId: 'u-doz' },
        seenAt(3),
        expect.anything(),
      );
    });

    it('sends nothing on Cancel', async () => {
      const d = deps(ready(converted()));
      pressNext('Cancel');

      await expect(runUnitChange(d, EGGS)).resolves.toBe(false);

      expect(change).not.toHaveBeenCalled();
      expect(d.reportFieldError).not.toHaveBeenCalled();
    });

    it('lists what each choice leaves behind where they differ', async () => {
      const d = deps(
        ready(converted({ willDropThresholds: true })),
        ready(setTo(1, { minQuantityAfter: 6 })),
      );
      pressNext('Cancel');

      await runUnitChange(d, EGGS);

      expect(alertMessage()).toBe(
        [
          'Is it 1 doz, or should 1 pc be converted?',
          'If set to 1 doz:',
          'Alert when below: 6 doz',
          'If converted:',
          'The low-stock alert levels will be cleared.',
        ].join('\n'),
      );
    });

    it('lists it once where they agree', async () => {
      const d = deps(
        ready(converted({ willDropNetWeight: true })),
        ready(setTo(1, { willDropNetWeight: true })),
      );
      pressNext('Cancel');

      await runUnitChange(d, EGGS);

      expect(alertMessage()).toBe(
        [
          'Is it 1 doz, or should 1 pc be converted?',
          'The package size will be removed.',
        ].join('\n'),
      );
    });
  });

  describe('where the conversion lands on the amount in the form', () => {
    // 0.999996 doz converts to 11.99995 pc: shown as the 12 typed, but not it.
    const noisy = converted({
      fromUnit: DOZ,
      toUnit: PC,
      quantityBefore: 0.999996,
      quantityAfter: 11.999952,
    });
    const TWELVE: UnitChangeTarget = { unitId: 'u-pc', amount: 12 };

    it('confirms once, and sets exactly the amount shown', async () => {
      const d = deps(
        ready(noisy),
        ready(setTo(12, { fromUnit: DOZ, toUnit: PC })),
      );
      pressNext('Change unit');

      await runUnitChange(d, TWELVE);

      expect(alertLabels()).toEqual(['Cancel', 'Change unit']);
      expect(alertMessage()).toBe('1 doz → 12 pc\nExact conversion.');
      expect(change).toHaveBeenCalledWith(
        { unitId: 'u-pc', resolution: 'RECOUNT', quantity: 12 },
        seenAt(3),
        expect.anything(),
      );
    });

    it('converts where setting would leave something else behind', async () => {
      const d = deps(
        ready(noisy),
        ready(
          setTo(12, { fromUnit: DOZ, toUnit: PC, willDropNetWeight: true }),
        ),
      );
      pressNext('Change unit');

      await runUnitChange(d, TWELVE);

      expect(change).toHaveBeenCalledWith(
        { unitId: 'u-pc' },
        seenAt(3),
        expect.anything(),
      );
    });
  });

  describe('a dozen on a stack of pieces, which only changes how it reads', () => {
    const reads = (
      quantity: number,
      shownIn: PreviewUnit,
    ): UnitChangePreview['displayAmountAfter'] => ({
      quantity,
      unit: shownIn,
      fraction: null,
    });
    const shownIn = (
      held: number,
      shown: UnitChangePreview['displayAmountAfter'],
    ) =>
      converted({
        toUnit: PC,
        quantityBefore: held,
        quantityAfter: held,
        displayAmountAfter: shown,
      });
    const setToDozen = () =>
      ready(
        setTo(12, {
          toUnit: PC,
          quantityBefore: 11,
          displayAmountAfter: reads(1, DOZ),
        }),
      );
    const ONE_DOZEN: UnitChangeTarget = {
      unitId: 'u-doz',
      amount: 1,
      shownBefore: '11 pc',
    };

    it('asks whether it is a dozen now, or keeps the count', async () => {
      const d = deps(ready(shownIn(11, reads(11, PC))), setToDozen());
      pressNext('Set to');

      await runUnitChange(d, ONE_DOZEN);

      expect(alertMessage()).toBe('Is it 1 doz, or keep 11 pc?');
      expect(alertLabels()).toEqual(['Set to 1 doz', 'Keep 11 pc', 'Cancel']);
      // The server restates the dozen in pieces.
      expect(change).toHaveBeenCalledWith(
        { unitId: 'u-doz', resolution: 'RECOUNT', quantity: 1 },
        seenAt(3),
        expect.anything(),
      );
    });

    it('keeps the count and only changes how it reads', async () => {
      const d = deps(ready(shownIn(11, reads(11, PC))), setToDozen());
      pressNext('Keep');

      await runUnitChange(d, ONE_DOZEN);

      expect(change).toHaveBeenCalledWith(
        { unitId: 'u-doz' },
        seenAt(3),
        expect.anything(),
      );
    });

    it('confirms once where both read the same', async () => {
      const d = deps(ready(shownIn(12, reads(1, DOZ))), setToDozen());
      pressNext('Change unit');

      await runUnitChange(d, { ...ONE_DOZEN, shownBefore: '12 pc' });

      expect(alertMessage()).toBe('12 pc → 1 doz\nExact conversion.');
      expect(change).toHaveBeenCalledWith(
        expect.objectContaining({ quantity: 1 }),
        seenAt(3),
        expect.anything(),
      );
    });

    it('shows a fraction where the server does, written as every quantity is', async () => {
      const quarter: UnitChangePreview['displayAmountAfter'] = {
        quantity: 0.25,
        unit: DOZ,
        fraction: '¼',
      };
      const d = deps(
        ready(shownIn(3, quarter)),
        ready(
          setTo(12, {
            toUnit: PC,
            quantityBefore: 3,
            displayAmountAfter: quarter,
          }),
        ),
      );
      pressNext('Change unit');

      await runUnitChange(d, { ...ONE_DOZEN, shownBefore: '3 pc' });

      expect(alertMessage()).toBe('3 pc → 1/4 doz\nExact conversion.');
    });
  });

  it('only converts an empty stack, which takes no amount', async () => {
    const d = deps(
      ready(converted({ quantityBefore: 0, quantityAfter: 0 })),
      ready(setTo(0, { willIgnoreQuantity: true })),
    );
    pressNext('Change unit');

    await runUnitChange(d, { unitId: 'u-doz', amount: 3 });

    expect(alertLabels()).toEqual(['Cancel', 'Change unit']);
    expect(change).toHaveBeenCalledWith(
      { unitId: 'u-doz' },
      seenAt(3),
      expect.anything(),
    );
  });

  describe('where no route exists: 2 ct of chicken as 1/2 lb', () => {
    const noRoute = converted({
      toUnit: LB,
      quantityBefore: 2,
      method: null,
      isExact: null,
      quantityAfter: null,
      refusal: refusal('quantity'),
    });
    const CHICKEN: UnitChangeTarget = { unitId: 'u-lb', amount: 0.5 };

    it('confirms the amount in the form as the stock', async () => {
      const d = deps(
        ready(noRoute),
        ready(setTo(0.5, { toUnit: LB, quantityBefore: 2 })),
      );
      pressNext('Change unit');

      await runUnitChange(d, CHICKEN);

      expect(alertMessage()).toBe(
        "2 pc → 1/2 lb\nThese units don't convert for this item, so the stock is set to this amount.",
      );
      expect(change).toHaveBeenCalledWith(
        { unitId: 'u-lb', resolution: 'RECOUNT', quantity: 0.5 },
        seenAt(3),
        expect.anything(),
      );
    });

    it('asks for an amount on its field where the server takes none', async () => {
      const d = deps(
        ready(noRoute),
        ready(
          setTo(0.5, {
            method: null,
            refusal: refusal('quantity'),
          }),
        ),
      );

      await expect(runUnitChange(d, CHICKEN)).resolves.toBe(false);

      expect(d.reportFieldError).toHaveBeenCalledWith(
        'quantityInput',
        "pc can't be converted to lb for this item, so enter how much you have in lb.",
      );
      expect(mockAlert).not.toHaveBeenCalled();
    });
  });

  describe('an approximate route', () => {
    const estimate = converted({
      toUnit: LB,
      quantityBefore: 2,
      isExact: false,
      quantityAfter: 1.5,
      refusal: refusal('resolution', true),
    });
    const TARGET: UnitChangeTarget = { unitId: 'u-lb', amount: 2 };

    it('offers the amount in the form beside the estimate', async () => {
      const d = deps(ready(estimate), ready(setTo(2, { toUnit: LB })));
      pressNext('Convert to about');

      await runUnitChange(d, TARGET);

      expect(alertLabels()).toEqual([
        'Set to 2 lb',
        'Convert to about 1 1/2 lb',
        'Cancel',
      ]);
      expect(change).toHaveBeenCalledWith(
        { unitId: 'u-lb', resolution: 'CONVERT' },
        seenAt(3),
        expect.anything(),
      );
    });

    it('sets the amount in the form', async () => {
      const d = deps(ready(estimate), ready(setTo(2, { toUnit: LB })));
      pressNext('Set to');

      await runUnitChange(d, TARGET);

      expect(change).toHaveBeenCalledWith(
        expect.objectContaining({ resolution: 'RECOUNT', quantity: 2 }),
        seenAt(3),
        expect.anything(),
      );
    });
  });

  describe('a measure becoming a count: 1 lb of butter into sticks', () => {
    const STICK = unit('u-stick', 'stick');
    const needsSize = converted({
      fromUnit: LB,
      toUnit: STICK,
      method: null,
      isExact: null,
      quantityAfter: null,
      refusal: refusal('packageSize'),
    });
    const set = ready(setTo(1, { fromUnit: LB, toUnit: STICK }));
    const BUTTER: UnitChangeTarget = { unitId: 'u-stick', amount: 1 };

    it('offers the amount in the form, or a package size to convert', async () => {
      const d = deps(ready(needsSize), set);
      pressNext('Set to');

      await runUnitChange(d, BUTTER);

      expect(alertMessage()).toBe(
        'To convert, enter how much one stick holds. Or set the stock to 1 stick.',
      );
      expect(alertLabels()).toEqual([
        'Set to 1 stick',
        'Enter package size',
        'Cancel',
      ]);
      expect(change).toHaveBeenCalledWith(
        expect.objectContaining({ quantity: 1 }),
        seenAt(3),
        expect.anything(),
      );
    });

    it('takes the user to the net weight to enter one', async () => {
      const d = deps(ready(needsSize), set);
      pressNext('Enter package size');

      await expect(runUnitChange(d, BUTTER)).resolves.toBe(false);

      expect(d.reportFieldError).toHaveBeenCalledWith(
        'netWeight',
        'To count this in stick, enter how much one stick holds, then save again.',
      );
      expect(change).not.toHaveBeenCalled();
    });

    it("converts by the form's net weight as one package", async () => {
      const packageSize = { netWeight: 4, netWeightUnitId: 'u-oz' };
      const sized = converted({
        fromUnit: LB,
        toUnit: STICK,
        method: 'WEIGHT',
        quantityAfter: 4,
      });
      const d = deps([ready(needsSize), ready(sized)], set);
      pressNext('Convert to');

      await runUnitChange(d, { ...BUTTER, packageSize });

      expect(d.preview).toHaveBeenCalledWith({
        unitId: 'u-stick',
        packageSize,
      });
      expect(alertLabels()).toContain('Convert to 4 sticks');
      expect(change).toHaveBeenCalledWith(
        { unitId: 'u-stick', packageSize },
        seenAt(3),
        expect.anything(),
      );
    });
  });

  describe('reports on its field', () => {
    it('the reason the change is refused', async () => {
      const d = deps(ready(converted({ conflictingPantryItemId: 'pi-2' })));

      await runUnitChange(d, EGGS);

      expect(d.reportFieldError).toHaveBeenCalledWith(
        'unit',
        'You already have this item tracked in doz. Change that one instead, or pick a different unit.',
      );
      expect(change).not.toHaveBeenCalled();
    });

    it('that a connection is needed, offline', async () => {
      const d = deps({ status: 'offline' }, { status: 'offline' });

      await runUnitChange(d, EGGS);

      expect(d.reportFieldError).toHaveBeenCalledWith(
        'unit',
        expect.stringContaining('needs a connection'),
      );
    });

    it('nothing without an account, which is offered instead', async () => {
      seedDevice(aDeviceProfile());
      const d = deps({ status: 'offline' }, { status: 'offline' });

      await expect(runUnitChange(d, EGGS)).resolves.toBe(false);

      expect(d.reportFieldError).not.toHaveBeenCalled();
      expect(mockAlert).toHaveBeenCalledWith(
        t('withoutAccount.neededTitle'),
        t('withoutAccount.neededBody'),
        expect.any(Array),
      );
    });

    it('a server refusal, on the field it names', async () => {
      const d = deps(ready(converted()));
      change.mockResolvedValue({
        status: 'failed',
        field: 'quantity',
        message: 'Enter an amount above 0.',
      });
      pressNext('Set to');

      await expect(runUnitChange(d, EGGS)).resolves.toBe(false);

      expect(d.reportFieldError).toHaveBeenCalledWith(
        'quantityInput',
        'Enter an amount above 0.',
      );
    });
  });

  it('shows the new figures when the stack moved on, and asks again', async () => {
    const d = deps([ready(converted()), ready(converted(), 4)]);
    change
      .mockResolvedValueOnce({ status: 'conflict' })
      .mockResolvedValueOnce({ status: 'changed' });
    pressNext('Convert to');
    pressNext('Convert to');

    await expect(runUnitChange(d, EGGS)).resolves.toBe(true);

    expect(alertMessage(1)).toMatch(
      /^This item changed while you were looking/,
    );
    expect(change).toHaveBeenLastCalledWith(
      { unitId: 'u-doz' },
      seenAt(4),
      expect.anything(),
    );
  });

  it('gives up after repeated conflicts', async () => {
    const d = deps(ready(converted()));
    change.mockResolvedValue({ status: 'conflict' });
    for (let i = 0; i < 3; i += 1) pressNext('Convert to');

    await expect(runUnitChange(d, EGGS)).resolves.toBe(false);

    expect(change).toHaveBeenCalledTimes(3);
    expect(d.reportFieldError).toHaveBeenCalledWith(
      'unit',
      "Couldn't change the unit. Try again.",
    );
  });
});
