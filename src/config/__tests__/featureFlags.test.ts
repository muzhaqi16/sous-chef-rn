import { FeatureFlagName } from '#graphql/generated/schemaTypes';
import { resolveFeatureFlags } from '#config/featureFlags';
import { isServerOwned, serverFlagsOf } from '#config/serverFeatureFlags';

describe('resolveFeatureFlags', () => {
  // The server decides per user; the build only allows.
  it('allows every capability but the phone model by default', () => {
    expect(resolveFeatureFlags({}, undefined)).toEqual({
      budgetAndPrices: true,
      deviceReceiptModel: false,
      deviceReceiptReading: true,
      gettingStarted: true,
      homeChangeFeed: true,
      ingredientPaste: true,
      listChangeFeed: true,
      localReplica: true,
      pantryChangeFeed: true,
      pantrySuggestions: true,
      pantryTrackingFoundation: true,
      receiptParsing: true,
      recipeCapturePhoto: true,
      recipeCaptureText: true,
      recipeCaptureUrl: true,
      storeMode: true,
      storeRoutes: true,
      storeShelfPrices: true,
    });
  });

  it("takes the fork's choice over the default", () => {
    expect(
      resolveFeatureFlags({ pantrySuggestions: false }, undefined),
    ).toMatchObject({ pantrySuggestions: false, ingredientPaste: true });
  });

  it("takes the build's choice over the fork's", () => {
    expect(
      resolveFeatureFlags(
        { pantrySuggestions: false },
        'pantrySuggestions=on, ingredientPaste = OFF, recipeCaptureText=off',
      ),
    ).toMatchObject({
      pantrySuggestions: true,
      pantryTrackingFoundation: true,
      ingredientPaste: false,
      recipeCaptureText: false,
      recipeCaptureUrl: true,
    });
  });

  it('lets a build turn store shelf prices off', () => {
    expect(resolveFeatureFlags({}, 'storeShelfPrices=off')).toMatchObject({
      storeShelfPrices: false,
      budgetAndPrices: true,
    });
  });

  it('lets a build turn the local replica off', () => {
    expect(resolveFeatureFlags({}, 'localReplica=off')).toMatchObject({
      localReplica: false,
      listChangeFeed: true,
    });
  });

  it('lets a build turn reading receipts on the phone off', () => {
    expect(resolveFeatureFlags({}, 'deviceReceiptReading=off')).toMatchObject({
      deviceReceiptReading: false,
      receiptParsing: true,
    });
  });

  it('ignores a flag or a value it does not know', () => {
    expect(
      resolveFeatureFlags({}, 'retiredFlag=off,ingredientPaste=maybe,,='),
    ).toEqual({
      budgetAndPrices: true,
      deviceReceiptModel: false,
      deviceReceiptReading: true,
      gettingStarted: true,
      homeChangeFeed: true,
      ingredientPaste: true,
      listChangeFeed: true,
      localReplica: true,
      pantryChangeFeed: true,
      pantrySuggestions: true,
      pantryTrackingFoundation: true,
      receiptParsing: true,
      recipeCapturePhoto: true,
      recipeCaptureText: true,
      recipeCaptureUrl: true,
      storeMode: true,
      storeRoutes: true,
      storeShelfPrices: true,
    });
  });
});

describe('serverFlagsOf', () => {
  it("reads the server's answer as the client's flags", () => {
    expect(
      serverFlagsOf([
        { flag: FeatureFlagName.RecipeCaptureUrl, enabled: true },
        { flag: FeatureFlagName.IngredientPaste, enabled: false },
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
