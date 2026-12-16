import { resolveFeatureFlags, type FeatureFlag } from '#config/featureFlags';
import { isServerOwned, serverFlagsOf } from '#config/serverFeatureFlags';

/** Every flag, and whether a build allows it by default. */
const DEFAULTS: readonly (readonly [FeatureFlag, boolean])[] = [
  ['budgetAndPrices', true],
  ['deviceReceiptModel', false],
  ['deviceReceiptReading', true],
  ['gettingStarted', true],
  ['ingredientPaste', true],
  ['pantrySuggestions', true],
  ['pantryTrackingFoundation', true],
  ['receiptParsing', true],
  ['recipeCapturePhoto', true],
  ['recipeCaptureText', true],
  ['recipeCaptureUrl', true],
  ['storeMode', true],
  ['storeRoutes', true],
  ['storeShelfPrices', true],
];

describe('resolveFeatureFlags', () => {
  // The server decides per user; the build only allows.
  it.each(DEFAULTS)(
    'allows every capability but the phone model by default: %s',
    (flag, allowed) => {
      expect(resolveFeatureFlags({}, undefined)(flag)).toBe(allowed);
    },
  );

  it("takes the fork's choice over the default", () => {
    const allows = resolveFeatureFlags({ pantrySuggestions: false }, undefined);

    expect([allows('pantrySuggestions'), allows('ingredientPaste')]).toEqual([
      false,
      true,
    ]);
  });

  it("takes the build's choice over the fork's", () => {
    const allows = resolveFeatureFlags(
      { pantrySuggestions: false },
      'pantrySuggestions=on, ingredientPaste = OFF, recipeCaptureText=off',
    );

    expect([
      allows('pantrySuggestions'),
      allows('pantryTrackingFoundation'),
      allows('ingredientPaste'),
      allows('recipeCaptureText'),
      allows('recipeCaptureUrl'),
    ]).toEqual([true, true, false, false, true]);
  });

  it('lets a build turn store shelf prices off', () => {
    const allows = resolveFeatureFlags({}, 'storeShelfPrices=off');

    expect([allows('storeShelfPrices'), allows('budgetAndPrices')]).toEqual([
      false,
      true,
    ]);
  });

  it('lets a build turn reading receipts on the phone off', () => {
    const allows = resolveFeatureFlags({}, 'deviceReceiptReading=off');

    expect([allows('deviceReceiptReading'), allows('receiptParsing')]).toEqual([
      false,
      true,
    ]);
  });

  it.each(DEFAULTS)(
    'ignores a flag or a value it does not know: %s',
    (flag, allowed) => {
      expect(
        resolveFeatureFlags(
          {},
          'retiredFlag=off,ingredientPaste=maybe,,=',
        )(flag),
      ).toBe(allowed);
    },
  );
});

describe('serverFlagsOf', () => {
  it("reads the server's answer as the client's flags", () => {
    expect(
      serverFlagsOf([
        { flag: 'RECIPE_CAPTURE_URL', enabled: true },
        { flag: 'INGREDIENT_PASTE', enabled: false },
      ]),
    ).toEqual({ recipeCaptureUrl: true, ingredientPaste: false });
  });

  it('ignores a flag a newer server names', () => {
    expect(serverFlagsOf([{ flag: 'MEAL_PLAN_AI', enabled: true }])).toEqual(
      {},
    );
  });

  it('knows which flags the server owns', () => {
    expect(isServerOwned('recipeCapturePhoto')).toBe(true);
    expect(isServerOwned('pantrySuggestions')).toBe(true);
  });
});
