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
        showTutorials: false,
        preferredUnitSystem: 'METRIC',
        storeMode: false,
        budgetAndPrices: true,
      }),
    ).toEqual({
      ui: { theme: 'DARK', showTutorials: false },
      regional: { preferredUnitSystem: 'METRIC' },
      shopping: { storeMode: false, budgetAndPrices: true },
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
    expect(settingsInput({ storeMode: true })).toEqual({
      shopping: { storeMode: true },
    });
  });
});

describe('a change sent only online', () => {
  it('is one that changes the currency', () => {
    expect(sendsOnline({ preferredCurrency: 'EUR' })).toBe(true);
  });

  it('is no other change', () => {
    expect(sendsOnline({ storeMode: false, timezone: 'Europe/Paris' })).toBe(
      false,
    );
  });
});

describe('the mirrored settings', () => {
  // Store mode on, prices hidden and not yet answered, money in dollars.
  it('start a signed-out device at the account defaults', () => {
    expect(MIRRORED_SETTINGS).toEqual({
      showTutorials: true,
      storeMode: true,
      budgetAndPrices: null,
      preferredCurrency: 'USD',
    });
  });

  it('take what a source states, a null answer included', () => {
    expect(mirroredFrom({ storeMode: false, budgetAndPrices: null })).toEqual({
      storeMode: false,
      budgetAndPrices: null,
    });
  });

  it('leave out what a source does not state', () => {
    expect(mirroredFrom({ showTutorials: false })).toEqual({
      showTutorials: false,
    });
    expect(mirroredFrom(null)).toEqual({});
  });
});

describe('a refused change', () => {
  it('puts back what it replaced, where no later change replaced it', () => {
    expect(
      refusedMirror(
        { storeMode: true, budgetAndPrices: null },
        { storeMode: false, budgetAndPrices: true },
        { storeMode: false, budgetAndPrices: false },
      ),
    ).toEqual({ storeMode: true });
  });
});
