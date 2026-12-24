import { addDaysToKey } from '#domain/dateKey';
import { getI18n } from '#i18n/config';
import { t } from '#i18n';
import type { Translate } from '#i18n/types';
import { ExpiryKind } from '#graphql/generated/schemaTypes';
import {
  compareExpiry,
  daysUntilExpiry,
  expiryAlert,
  expiryFromDays,
  expiryLabel,
  expiryWhen,
  freezeMove,
  packageExpiryLabel,
  readExpiry,
  hasPassed,
  stillGoodMove,
  stillGoodMoves,
  suggestedFreeze,
} from '#domain/expiry';

describe('daysUntilExpiry', () => {
  const today = '2026-09-21';

  it('counts calendar days from the given day', () => {
    expect(daysUntilExpiry('2026-09-21', today)).toBe(0);
    expect(daysUntilExpiry('2026-09-22', today)).toBe(1);
    expect(daysUntilExpiry('2026-09-19', today)).toBe(-2);
    expect(daysUntilExpiry('2026-10-01', today)).toBe(10);
  });
});

/**
 * Every surface's tone and text read one state, so none can split at its own
 * boundary. Every boundary is pinned, so a new state cannot land on one side.
 */
describe('the expiry ladder', () => {
  it.each([
    [-8, 'passed', 'danger'],
    [-1, 'passed', 'danger'],
    [0, 'today', 'warning'],
    [1, 'soon', 'warning'],
    // The badge's window: every item `PantryStats.expiringCount` counts.
    [7, 'soon', 'warning'],
    [8, 'later', null],
  ])('a stated date %i days away is %s, raising %s', (days, state, alert) => {
    for (const kind of [ExpiryKind.Label, null]) {
      const reading = expiryFromDays(days, kind);
      expect(reading.state).toBe(state);
      expect(expiryAlert(reading)).toBe(alert);
    }
  });

  it.each([
    [-2, 'passed', 'danger', '≈ Expired 2 days ago'],
    [-1, 'passed', 'warning', 'Due a check'],
    [0, 'today', 'warning', 'May expire soon'],
    [7, 'soon', 'warning', 'May expire soon'],
    [8, 'later', null, '≈ Expires in 8 days'],
  ])(
    'a perishable guess %i days away is %s, raises %s and reads "%s"',
    (days, state, alert, text) => {
      const reading = expiryFromDays(days, ExpiryKind.PerishableEstimate);
      expect(reading.state).toBe(state);
      expect(expiryAlert(reading)).toBe(alert);
      expect(expiryLabel(reading, t)).toBe(text);
    },
  );

  // The bug in one line: today has not expired.
  it('does not call an item expiring today expired', () => {
    expect(expiryAlert(expiryFromDays(0, ExpiryKind.Label))).toBe('warning');
  });

  it.each([
    [-30, 'check'],
    [-1, 'check'],
    [0, 'later'],
    [5, 'later'],
  ])(
    'a long-life estimate %i days away is %s and never alerts',
    (days, state) => {
      const reading = expiryFromDays(days, ExpiryKind.LongLifeEstimate);
      expect(reading.state).toBe(state);
      expect(expiryAlert(reading)).toBeNull();
    },
  );

  it('reads no date as no reading', () => {
    expect(readExpiry(null, ExpiryKind.Label, '2026-09-21')).toBeNull();
    expect(expiryAlert(null)).toBeNull();
  });
});

describe('expiryLabel', () => {
  it.each([
    [-1, 'Expired 1 day ago'],
    [-3, 'Expired 3 days ago'],
    [0, 'Expires today'],
    [1, 'Expires tomorrow'],
    [2, 'Expires in 2 days'],
    [10, 'Expires in 10 days'],
  ])('a stated date %i days away reads "%s"', (days, expected) => {
    expect(expiryLabel(expiryFromDays(days, ExpiryKind.Label), t)).toBe(
      expected,
    );
  });

  it('asks for a check on a passed long-life estimate', () => {
    expect(
      expiryLabel(expiryFromDays(-21, ExpiryKind.LongLifeEstimate), t),
    ).toBe(t('labels.expiryDueCheck'));
  });

  it.each([
    ['es', 'Caduca en 3 días', 'Caducó hace 1 día'],
    ['it', 'Scade tra 3 giorni', 'Scaduto 1 giorno fa'],
    ['sq', 'Skadon për 3 ditë', 'Skaduar 1 ditë më parë'],
  ])('%s pluralises both counted states', (locale, inThree, oneAgo) => {
    const translate: Translate<'common'> = getI18n().getFixedT(locale);
    expect(expiryLabel(expiryFromDays(3, null), translate)).toBe(inThree);
    expect(expiryLabel(expiryFromDays(-1, null), translate)).toBe(oneAgo);
  });
});

describe('packageExpiryLabel', () => {
  const { Label, PerishableEstimate } = ExpiryKind;

  it.each([
    [0, PerishableEstimate, false, 'May expire soon\n≈ Today'],
    [6, PerishableEstimate, false, 'May expire soon\n≈ 6 days'],
    [6, PerishableEstimate, true, '≈ Best within 6 days'],
    [-1, PerishableEstimate, false, 'Due a check'],
    [6, Label, false, 'Expires in 6 days'],
  ])('%i days away, %s, frozen %s, reads "%s"', (days, kind, frozen, text) => {
    expect(packageExpiryLabel(expiryFromDays(days, kind, frozen), t)).toBe(
      text,
    );
  });
});

describe('expiryWhen', () => {
  it.each([
    [-3, ExpiryKind.Label, '3 days ago'],
    [0, ExpiryKind.Label, 'Today'],
    [1, ExpiryKind.Label, 'Tomorrow'],
    [5, ExpiryKind.PerishableEstimate, '≈ 5 days'],
  ])('%i days away, %s, reads "%s"', (days, kind, expected) => {
    expect(expiryWhen(expiryFromDays(days, kind), t)).toBe(expected);
  });
});

describe('a frozen stack', () => {
  const { Label, PerishableEstimate, LongLifeEstimate } = ExpiryKind;

  it.each([
    [90, LongLifeEstimate, '≈ Best within 3 months', null],
    [6, Label, 'Best within 6 days', 'warning'],
    [1, Label, 'Best within 1 day', 'warning'],
    [0, PerishableEstimate, '≈ Best eaten today', 'warning'],
    [-1, PerishableEstimate, 'Past its best', 'warning'],
    [-3, PerishableEstimate, 'Past its best', 'danger'],
    [-5, Label, 'Past its best', 'danger'],
    [-3, LongLifeEstimate, 'Past its best', null],
  ])(
    '%i days from its date, %s, reads "%s" and raises %s',
    (days, kind, text, alert) => {
      const reading = expiryFromDays(days, kind, true);
      expect(expiryLabel(reading, t)).toBe(text);
      expect(expiryAlert(reading)).toBe(alert);
    },
  );

  it('says when in months from two on', () => {
    const when = (days: number) =>
      expiryWhen(expiryFromDays(days, LongLifeEstimate, true), t);
    expect([when(59), when(90)]).toEqual(['≈ 59 days', '≈ 3 months']);
  });
});

describe('compareExpiry', () => {
  it('orders the earliest date first and an undated one last', () => {
    expect(
      ['2026-10-02', null, '2026-09-30', undefined, '2026-10-01'].sort(
        compareExpiry,
      ),
    ).toEqual(['2026-09-30', '2026-10-01', '2026-10-02', null, undefined]);
  });
});

describe('hasPassed', () => {
  const { Label, PerishableEstimate, LongLifeEstimate } = ExpiryKind;

  it.each([
    [Label, 0, false],
    [Label, 1, true],
    [null, 1, true],
    [PerishableEstimate, 1, false],
    [PerishableEstimate, 2, true],
    [LongLifeEstimate, 1, false],
    [LongLifeEstimate, 2, true],
  ])('a %s date %i days ago: %s', (kind, daysAgo, passed) => {
    expect(
      hasPassed(addDaysToKey('2026-11-15', -daysAgo), kind, '2026-11-15'),
    ).toBe(passed);
  });
});

describe('stillGoodMove', () => {
  const today = '2026-11-15';
  const yogurt = (expiresOn: string | null) => ({
    expiresOn,
    stillGoodStepDays: 4,
    stillGoodKind: ExpiryKind.PerishableEstimate,
    stillGoodMaxDays: 365,
    shelfLifeDays: null,
    isKeptFrozen: false,
  });

  // Never more than the API allows, however long the food keeps elsewhere; the
  // days are stated where not the step.
  it.each([
    {
      food: 'of unknown shelf life',
      shelfLifeDays: null,
      step: 4,
      days: [4, 7],
    },
    { food: 'that keeps 5 days', shelfLifeDays: 5, step: 3, days: [3] },
    {
      food: 'that keeps 21 days',
      shelfLifeDays: 21,
      step: 11,
      days: [3, 7, 11],
    },
    { food: 'that keeps 7 days', shelfLifeDays: 7, step: 4, days: [4] },
    {
      food: 'after a short answer',
      shelfLifeDays: null,
      step: 3,
      days: [3, 7],
    },
    {
      food: 'allowed 1 day, of unknown shelf life',
      shelfLifeDays: null,
      step: 1,
      most: 1,
      days: [1],
    },
    {
      food: 'allowed 2 days, asked again',
      shelfLifeDays: 4,
      step: 8,
      most: 2,
      days: [2],
    },
    {
      food: 'allowed 1 day, sold frozen',
      shelfLifeDays: 90,
      step: 1,
      most: 1,
      days: [1],
    },
    {
      food: 'kept frozen',
      shelfLifeDays: 2,
      step: 60,
      frozen: true,
      days: [60],
    },
  ])('gives food $food $days days', row => {
    const moves = stillGoodMoves(
      {
        ...yogurt(today),
        stillGoodStepDays: row.step,
        stillGoodMaxDays: row.most ?? 365,
        shelfLifeDays: row.shelfLifeDays,
        isKeptFrozen: row.frozen ?? false,
      },
      today,
    );
    expect(moves.map(move => daysUntilExpiry(move.expiresOn, today))).toEqual(
      row.days,
    );
    expect(moves.map(move => move.statedDays)).toEqual(
      row.days.map(days => (days === row.step ? null : days)),
    );
  });

  it('moves a date that has come on by the step, as a guess', () => {
    expect(stillGoodMove(yogurt('2026-11-13'), today)).toEqual({
      expiresOn: '2026-11-19',
      expiryKind: ExpiryKind.PerishableEstimate,
      statedDays: null,
    });
    expect(stillGoodMove(yogurt(today), today)?.expiresOn).toBe('2026-11-19');
  });

  it('offers nothing while the date is ahead, or with no date', () => {
    expect(stillGoodMove(yogurt('2026-11-16'), today)).toBeNull();
    expect(stillGoodMove(yogurt(null), today)).toBeNull();
  });
});

describe('freezing a stack', () => {
  const today = '2026-12-23';
  const frozen = {
    expiresOn: '2027-03-22',
    expiryKind: ExpiryKind.LongLifeEstimate,
  };
  const beef = {
    heldQuantity: 2,
    expiresOn: '2026-12-25',
    expiryKind: ExpiryKind.PerishableEstimate,
    ifFrozenExpiresOn: frozen.expiresOn,
    ifFrozenExpiryKind: frozen.expiryKind,
  };

  it.each([
    ['today', '2026-12-23', true],
    ['3 days away', '2026-12-26', true],
    ['4 days away', '2026-12-27', false],
  ])(
    'can freeze a stack dated %s, and suggests it only when near',
    (_when, expiresOn, suggested) => {
      const stack = { ...beef, expiresOn };
      expect(freezeMove(stack, today)).toEqual(frozen);
      expect(suggestedFreeze(stack, today)).toEqual(suggested ? frozen : null);
    },
  );

  it.each([
    ['past its date', { expiresOn: '2026-12-22' }],
    ['used up', { heldQuantity: 0 }],
    [
      'with no freezer date',
      { ifFrozenExpiresOn: null, ifFrozenExpiryKind: null },
    ],
  ])('offers nothing for a stack %s', (_why, change) => {
    const stack = { ...beef, ...change };
    expect(freezeMove(stack, today)).toBeNull();
    expect(suggestedFreeze(stack, today)).toBeNull();
  });

  it('offers freezing without suggesting it while no date alerts', () => {
    for (const change of [
      { expiresOn: null, expiryKind: null },
      { expiryKind: ExpiryKind.LongLifeEstimate },
    ]) {
      const stack = { ...beef, ...change };
      expect(freezeMove(stack, today)).toEqual(frozen);
      expect(suggestedFreeze(stack, today)).toBeNull();
    }
  });
});
