import {
  isPickCurrent,
  isPlanActiveOn,
  resolveCurrentMealPlan,
} from '../planInView';

const TODAY = '2026-03-10';

/** One covers today from its latest start, one from an earlier, one is over. */
const plans = [
  { id: 'weekly', startsOn: '2026-03-08', endsOn: '2026-03-14' },
  { id: 'march', startsOn: '2026-03-01', endsOn: '2026-03-31' },
  { id: 'old', startsOn: '2026-02-01', endsOn: '2026-02-07' },
];

describe('isPlanActiveOn', () => {
  const week = { startsOn: '2026-03-08', endsOn: '2026-03-14' };

  it('is active on a day inside the plan', () => {
    expect(isPlanActiveOn(week, '2026-03-10')).toBe(true);
  });

  it('is active on its first day and not the day before', () => {
    expect(isPlanActiveOn(week, '2026-03-08')).toBe(true);
    expect(isPlanActiveOn(week, '2026-03-07')).toBe(false);
  });

  it('is active through the whole of its last day and not the day after', () => {
    expect(isPlanActiveOn(week, '2026-03-14')).toBe(true);
    expect(isPlanActiveOn(week, '2026-03-15')).toBe(false);
  });

  it('is active on the one day of a one-day plan, and on no other', () => {
    const oneDay = { startsOn: '2026-03-10', endsOn: '2026-03-10' };

    expect(isPlanActiveOn(oneDay, '2026-03-09')).toBe(false);
    expect(isPlanActiveOn(oneDay, '2026-03-10')).toBe(true);
    expect(isPlanActiveOn(oneDay, '2026-03-11')).toBe(false);
  });

  it('orders days across a month and a year boundary', () => {
    const overNewYear = { startsOn: '2026-12-28', endsOn: '2027-01-03' };

    expect(isPlanActiveOn(overNewYear, '2026-12-31')).toBe(true);
    expect(isPlanActiveOn(overNewYear, '2027-01-03')).toBe(true);
    expect(isPlanActiveOn(overNewYear, '2027-01-04')).toBe(false);
    expect(isPlanActiveOn(overNewYear, '2026-12-27')).toBe(false);
  });
});

describe('resolveCurrentMealPlan', () => {
  const upcomingSoon = {
    id: 'soon',
    startsOn: '2026-03-12',
    endsOn: '2026-03-18',
  };
  const upcomingLater = {
    id: 'later',
    startsOn: '2026-04-01',
    endsOn: '2026-04-07',
  };

  it('prefers the latest-starting active plan', () => {
    expect(resolveCurrentMealPlan(plans, TODAY)?.id).toBe('weekly');
  });

  it('takes the nearest upcoming plan when none is active, in any order', () => {
    expect(
      resolveCurrentMealPlan([upcomingLater, plans[2]!, upcomingSoon], TODAY)
        ?.id,
    ).toBe('soon');
  });

  // A plan's last day is one of its days: it is current until that day ends.
  it.each([
    ['its last day', '2026-03-05', '2026-03-11', '2026-03-11', 'ours'],
    [
      'the one day of a one-day plan',
      '2026-03-11',
      '2026-03-11',
      '2026-03-11',
      'ours',
    ],
    [
      'the day after its last day',
      '2026-03-05',
      '2026-03-11',
      '2026-03-12',
      'soon',
    ],
  ])(
    'judges the current plan on %s, over one starting the day after',
    (_day, startsOn, endsOn, today, current) => {
      const ours = { id: 'ours', startsOn, endsOn };

      expect(resolveCurrentMealPlan([upcomingSoon, ours], today)?.id).toBe(
        current,
      );
    },
  );

  it('takes a plan that starts today as active, not as upcoming', () => {
    expect(
      resolveCurrentMealPlan([upcomingLater, upcomingSoon], '2026-03-12')?.id,
    ).toBe('soon');
    expect(
      resolveCurrentMealPlan([upcomingSoon, plans[1]!], '2026-03-12')?.id,
    ).toBe('soon');
  });

  it('is null when every plan has ended', () => {
    expect(resolveCurrentMealPlan([plans[2]!], TODAY)).toBeNull();
  });
});

describe('isPickCurrent', () => {
  const thisWeek = { startsOn: '2026-03-08', endsOn: '2026-03-14' };
  const nextWeek = { startsOn: '2026-03-15', endsOn: '2026-03-21' };

  it.each([
    ['a plan covering today, picked days ago', thisWeek, '2026-03-08', true],
    ['a plan not covering today, picked today', nextWeek, TODAY, true],
    ['a plan not covering today, picked before', nextWeek, '2026-03-09', false],
    ['a plan not covering today, picked no known day', nextWeek, null, false],
  ])('judges %s', (_pick, plan, pickedOn, current) => {
    expect(isPickCurrent(plan, pickedOn, TODAY)).toBe(current);
  });
});
