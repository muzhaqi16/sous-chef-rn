import {
  MIRRORED_SETTINGS,
  mirroredFrom,
  refusedMirror,
  sendsOnline,
  settingsInput,
} from '#domain/serverSettings';

describe('settingsInput', () => {
  it('puts each setting in the group updateSettings takes it in', () => {
    expect(
      settingsInput({
        theme: 'DARK',
        isTutorialsEnabled: false,
        preferredUnitSystem: 'METRIC',
        isStoreModeEnabled: false,
        isBudgetAndPricesEnabled: true,
      }),
    ).toEqual({
      ui: { theme: 'DARK', isTutorialsEnabled: false },
      regional: { preferredUnitSystem: 'METRIC' },
      shopping: { isStoreModeEnabled: false, isBudgetAndPricesEnabled: true },
    });
  });

  it('sends the language, the zone and the currency as regional settings', () => {
    expect(
      settingsInput({
        language: 'fr',
        timezone: 'Europe/Paris',
        preferredCurrency: 'EUR',
      }),
    ).toEqual({
      regional: {
        language: 'fr',
        timezone: 'Europe/Paris',
        preferredCurrency: 'EUR',
      },
    });
  });

  it('sends no group a change leaves alone', () => {
    expect(settingsInput({ isStoreModeEnabled: true })).toEqual({
      shopping: { isStoreModeEnabled: true },
    });
  });
});

describe('a change sent only online', () => {
  it('is one that changes the currency', () => {
    expect(sendsOnline({ preferredCurrency: 'EUR' })).toBe(true);
  });

  it('is no other change', () => {
    expect(
      sendsOnline({ isStoreModeEnabled: false, timezone: 'Europe/Paris' }),
    ).toBe(false);
  });
});

describe('the mirrored settings', () => {
  // Store mode on, prices hidden and not yet answered, money in dollars.
  it('start a signed-out device at the account defaults', () => {
    expect(MIRRORED_SETTINGS).toEqual({
      isTutorialsEnabled: true,
      isStoreModeEnabled: true,
      isBudgetAndPricesEnabled: null,
      preferredCurrency: 'USD',
    });
  });

  it('take what a source states, a null answer included', () => {
    expect(
      mirroredFrom({
        isStoreModeEnabled: false,
        isBudgetAndPricesEnabled: null,
      }),
    ).toEqual({
      isStoreModeEnabled: false,
      isBudgetAndPricesEnabled: null,
    });
  });

  it('leave out what a source does not state', () => {
    expect(mirroredFrom({ isTutorialsEnabled: false })).toEqual({
      isTutorialsEnabled: false,
    });
    expect(mirroredFrom(null)).toEqual({});
  });
});

describe('a refused change', () => {
  it('puts back what it replaced, where no later change replaced it', () => {
    expect(
      refusedMirror(
        { isStoreModeEnabled: true, isBudgetAndPricesEnabled: null },
        { isStoreModeEnabled: false, isBudgetAndPricesEnabled: true },
        { isStoreModeEnabled: false, isBudgetAndPricesEnabled: false },
      ),
    ).toEqual({ isStoreModeEnabled: true });
  });
});
