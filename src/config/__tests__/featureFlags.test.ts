import { resolveFeatureFlags } from '#config/featureFlags';
import { isServerOwned, serverFlagsOf } from '#config/serverFeatureFlags';

describe('resolveFeatureFlags', () => {
  // The server decides per user; the build only allows.
  it("takes a flag's default when neither the fork nor the build chooses", () => {
    const allows = resolveFeatureFlags({}, undefined);

    expect([allows('deviceReceiptModel'), allows('ingredientPaste')]).toEqual([
      false,
      true,
    ]);
  });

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

  it('ignores a flag or a value it does not know', () => {
    const allows = resolveFeatureFlags(
      {},
      'retiredFlag=off,ingredientPaste=maybe,,=',
    );

    expect(allows('ingredientPaste')).toBe(true);
  });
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
    expect(isServerOwned('pantryCheck')).toBe(true);
  });
});
