'use no memo';

import type { ComponentProps } from 'react';
import { resetNumberFormatterCache } from '#utils/formatters/number';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { DeepPartial } from '@apollo/client/utilities';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aHome, noHomes } from '#/test-utils/builders/home';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import { aPantry } from '#/test-utils/builders/pantry';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import { namedUnit, theUnits, unitIdOf } from '#/test-utils/builders/reference';
import {
  EdgeServer,
  renderScreenOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useStore } from '#store';
import { TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { toastService } from '#services/toastService';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { UNKNOWN_AMOUNT } from '#utils/formatters/number';
import {
  GetPantryLedgerAnalyticsDocument,
  GetPantryUsageAnalyticsDocument,
  GetPantryWasteAnalyticsDocument,
  type GetPantryLedgerAnalyticsQuery,
  type GetPantryWasteAnalyticsQuery,
} from '#features/pantry/graphql/pantry.generated';
import { kitTestIDs } from '#components/testIDs';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { PantryAnalytics } from '../PantryAnalytics';
import { pullToRefresh } from '#/test-utils/pullToRefresh';

const t = translateIn('pantry');

type WasteAnswer = DeepPartial<GetPantryWasteAnalyticsQuery>;
type LedgerAnswer = DeepPartial<GetPantryLedgerAnalyticsQuery>;
type Waste = NonNullable<NonNullable<WasteAnswer['pantry']>['wasteAnalytics']>;
type Ledger = NonNullable<
  NonNullable<LedgerAnswer['pantry']>['ledgerAnalytics']
>;
type Summary = NonNullable<Ledger['summary']>;
type Costs = NonNullable<Ledger['costAnalytics']>;

const READS = [
  GetPantryUsageAnalyticsDocument,
  GetPantryWasteAnalyticsDocument,
  GetPantryLedgerAnalyticsDocument,
];

/** A period's waste: nothing costed, nothing listed, unless stated. */
const waste = (stated: Waste = {}): WasteAnswer => ({
  pantry: {
    id: 'p1',
    wasteAnalytics: {
      totalWasteCount: 5,
      // A share of 0 to 1, as the server states it.
      wasteRate: 0.105,
      valueByCurrency: [],
      compostedCount: 0,
      recycledCount: 2,
      wasteTrend: [],
      wasteByReason: [],
      topWastedItems: [],
      ...stated,
    },
  },
});

/** A period's ledger: no movement, no cost, unless stated. */
const ledger = ({
  summary = {},
  ...stated
}: Omit<Ledger, 'summary'> & { summary?: Summary } = {}): LedgerAnswer => ({
  pantry: {
    id: 'p1',
    ledgerAnalytics: {
      summary: {
        totalAdded: inGrams(0),
        totalConsumed: inGrams(0),
        totalWasted: inGrams(0),
        netQuantity: inGrams(0),
        additionCount: 0,
        consumptionCount: 0,
        additionsByUnit: [],
        consumptionByUnit: [],
        ...summary,
      },
      periodData: [],
      costAnalytics: null,
      topRestockedItems: [],
      ...stated,
    },
  },
});

const spent = (amount: number, currencyCode: string) => ({
  amount: String(amount),
  currencyCode,
});

// The device holds no unit here, so each reads as the answer names it.
/** `value` grams, as the server states a total. */
const inGrams = (value: number) => ({
  value,
  unitId: unitIdOf('g'),
  unit: namedUnit('g'),
});

const unitCost = (
  amount: number,
  currencyCode: string,
  unitSymbol: string,
) => ({
  money: spent(amount, currencyCode),
  per: { value: 1, unitId: unitIdOf(unitSymbol), unit: namedUnit(unitSymbol) },
});

interface Open {
  ledgerAnswer?: LedgerAnswer;
  wasteAnswer?: WasteAnswer;
  pricesOn?: boolean;
  /** What opened it: a pantry, unless a notification's range. */
  params?: ComponentProps<typeof PantryAnalytics>['route']['params'];
  /** The homes and pantries the device holds. */
  household?: readonly Seed[];
  /** States what the server does beyond answering each tab's period. */
  server?: (server: EdgeServer) => EdgeServer;
}

function renderAnalytics({
  ledgerAnswer = ledger(),
  wasteAnswer = waste(),
  pricesOn = true,
  params = { pantryId: 'p1' },
  household = [],
  server: stating = server => server,
}: Open = {}) {
  const server = stating(
    new EdgeServer()
      .answers(GetPantryUsageAnalyticsDocument, {
        pantry: {
          id: 'p1',
          usageAnalytics: {
            totalUsageCount: 42,
            averageUsageCountPerDay: 2.46,
            usageTrend: [],
            usageByPurpose: [{ purpose: 'COOKING', count: 42, percent: 100 }],
            usageBySource: [],
            topUsedItems: [],
          },
        },
      })
      .answers(GetPantryWasteAnalyticsDocument, wasteAnswer)
      .answers(GetPantryLedgerAnalyticsDocument, ledgerAnswer),
  );
  // The screen itself: its registration loads it lazily, which Jest can't.
  renderScreenOnDevice(
    PantryAnalytics,
    { name: 'PantryAnalytics', params },
    {
      seed: [
        anAccount({ pricesOn }),
        theUnits('g', 'l', 'cup', 'kg', 'pc'),
        ...household,
      ],
      link: server.link,
      realLinks: true,
    },
  );
  return server;
}

/** The screen once every tab's period has been read. */
async function openAnalytics(open: Open = {}) {
  const server = renderAnalytics(open);
  for (const read of READS) await server.answered(read);
  return server;
}

const openTab = (title: string) =>
  fireEvent.press(screen.getByRole('tab', { name: title }));

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({
    isOnline: true,
    apiReachable: true,
    selectedHomeId: null,
    selectedPantryId: null,
    isHomeSelectionReady: true,
  });
});

describe('the screen', () => {
  it('reads the pantry it was opened on, over the last month', async () => {
    const server = await openAnalytics();

    expect(server.requestsFor(GetPantryUsageAnalyticsDocument)).toEqual([
      {
        pantryId: 'p1',
        filter: { dateRangePreset: 'LAST_MONTH', topItemsLimit: 10 },
      },
    ]);
  });

  it('opened on a range alone, reads the pantry the app is on', async () => {
    const server = await openAnalytics({
      params: { dateRange: 'LAST_WEEK' },
      household: [
        aHome({ id: 'h1', pantries: ['p1', 'p2'] }),
        aPantry({ id: 'p2', homeId: 'h1', selected: true }),
      ],
    });

    for (const read of READS) {
      expect(server.requestsFor(read)).toEqual([
        expect.objectContaining({
          pantryId: 'p2',
          filter: { dateRangePreset: 'LAST_WEEK', topItemsLimit: 10 },
        }),
      ]);
    }
  });

  it('opened on stated days, reads them whole and keeps them beside the ranges', async () => {
    const server = await openAnalytics({
      params: {
        pantryId: 'p1',
        dateRange: { startsOn: '2026-12-07', endsOn: '2026-12-13' },
      },
    });
    const days = {
      customRange: {
        startsAt: new Date(2026, 11, 7).toISOString(),
        endsAt: new Date(2026, 11, 13, 23, 59, 59, 999).toISOString(),
      },
      topItemsLimit: 10,
    };
    const daysChip = () =>
      screen.getByRole('button', { name: /Dec 7 – Dec 13/ });

    for (const read of READS) {
      expect(server.requestsFor(read)).toEqual([
        expect.objectContaining({ filter: days }),
      ]);
    }
    expect(daysChip()).toBeSelected();

    fireEvent.press(screen.getByText(t('dateRange.month')));
    for (const read of READS) await server.answered(read, 2);

    expect(daysChip()).not.toBeSelected();
    fireEvent.press(daysChip());
    expect(daysChip()).toBeSelected();
  });

  it.each([
    {
      held: 'a home whose pantries are still to be read',
      household: [aHome({ id: 'h1', pantries: ['p1'], pantriesRead: false })],
      shows: () => screen.getByTestId(kitTestIDs.stateLoading),
    },
    {
      held: 'a home with no pantry',
      household: [aHome({ id: 'h1' })],
      shows: () => screen.getByText(t('pantryScreen.noPantriesTitle')),
    },
    {
      held: 'no home',
      household: [noHomes],
      shows: () => screen.getByText(t('pantryScreen.noPantriesTitle')),
    },
  ])('states no figures with $held', ({ household, shows }) => {
    renderAnalytics({ params: { dateRange: 'LAST_WEEK' }, household });

    expect(shows()).toBeVisible();
    expect(
      screen.queryByText(t('pantryAnalytics.totalUsage')),
    ).not.toBeOnTheScreen();
  });

  it('reads every tab again over a picked range', async () => {
    const server = await openAnalytics();

    fireEvent.press(screen.getByText(t('dateRange.week')));
    for (const read of READS) await server.answered(read, 2);

    for (const read of READS) {
      expect(server.requestsFor(read).at(-1)).toMatchObject({
        filter: { dateRangePreset: 'LAST_WEEK' },
      });
    }
  });

  it('refreshes every tab on a pull', async () => {
    const server = await openAnalytics();

    await pullToRefresh(screen.getByTestId(pantryTestIDs.analyticsTab));

    for (const read of READS) await server.answered(read, 2);
    expect(toastService.error).not.toHaveBeenCalled();
  });

  it.each([
    [
      'gets no answer',
      new NetworkRequestError('Network request failed'),
      'errors.refreshNoConnection',
    ],
    [
      'is refused',
      aRefusal(TopLevelErrorCode.InternalServerError),
      'errors.refreshFailed',
    ],
  ] as const)(
    'keeps its figures and charts when a pull %s, and says why',
    async (_, failure, message) => {
      const server = await openAnalytics();
      server.fails(GetPantryUsageAnalyticsDocument, failure);

      await pullToRefresh(screen.getByTestId(pantryTestIDs.analyticsTab));
      await waitFor(() => {
        expect(toastService.error).toHaveBeenCalledWith(t(message));
      });

      expect(toastService.error).toHaveBeenCalledTimes(1);
      expect(screen.getByText('42')).toBeVisible();
      expect(screen.getByText(t('usagePurpose.COOKING'))).toBeVisible();
      // The trend, the sources and the top items had nothing to draw before it.
      expect(screen.getAllByText(t('labels.noDataAvailable'))).toHaveLength(3);
    },
  );

  it.each([
    {
      tab: 'usage',
      title: () => t('labels.usage'),
      read: GetPantryUsageAnalyticsDocument,
      figures: 2,
    },
    {
      tab: 'waste',
      title: () => t('pantryAnalytics.tabWaste'),
      read: GetPantryWasteAnalyticsDocument,
      figures: 5,
    },
    {
      tab: 'ledger',
      title: () => t('pantryAnalytics.tabLedger'),
      read: GetPantryLedgerAnalyticsDocument,
      figures: 2,
    },
  ])(
    'says the $tab tab could not be loaded, never that it is empty, and loads it when asked again',
    async ({ title, read, figures }) => {
      const server = await openAnalytics({
        server: stating =>
          stating.fails(read, aRefusal(TopLevelErrorCode.InternalServerError), {
            times: 1,
          }),
      });
      openTab(title());

      expect(screen.getByText(t('dataState.errorTitle'))).toBeVisible();
      expect(screen.getAllByText(UNKNOWN_AMOUNT)).toHaveLength(figures);
      expect(screen.queryByText('0')).toBeNull();
      expect(screen.queryByText(t('labels.noDataAvailable'))).toBeNull();

      fireEvent.press(
        screen.getByRole('button', { name: t('labels.tryAgain') }),
      );
      await server.answered(read, 2);

      expect(screen.queryByText(t('dataState.errorTitle'))).toBeNull();
      expect(
        screen.getAllByText(t('labels.noDataAvailable')).length,
      ).toBeGreaterThan(0);
      expect(toastService.error).not.toHaveBeenCalled();
    },
  );

  it('titles its three tabs', async () => {
    await openAnalytics();

    for (const title of [
      t('labels.usage'),
      t('pantryAnalytics.tabWaste'),
      t('pantryAnalytics.tabLedger'),
    ]) {
      expect(screen.getByRole('tab', { name: title })).toBeTruthy();
    }
  });
});

describe('usage', () => {
  const NumberFormat = Intl.NumberFormat;
  afterEach(() => {
    jest.restoreAllMocks();
    resetNumberFormatterCache();
  });

  it.each([
    ['a point', 'en-US', '2.5'],
    ['a comma', 'es-ES', '2,5'],
  ])(
    'shows how much was used, and how much a day, on a phone that writes %s',
    async (_, locale, perDay) => {
      resetNumberFormatterCache();
      jest
        .spyOn(Intl, 'NumberFormat')
        .mockImplementation(
          (_requested, options) => new NumberFormat(locale, options),
        );
      await openAnalytics();

      expect(screen.getByText('42')).toBeTruthy();
      expect(screen.getByText(perDay)).toBeTruthy();
    },
  );
});

describe('offline', () => {
  beforeEach(() => useStore.setState({ apiReachable: false }));

  const failed = (server: EdgeServer) =>
    READS.reduce(
      (refusing, read) => refusing.fails(read, new Error('offline')),
      server,
    );

  it.each([
    { tab: 'usage', title: () => t('labels.usage') },
    { tab: 'waste', title: () => t('pantryAnalytics.tabWaste') },
    { tab: 'ledger', title: () => t('pantryAnalytics.tabLedger') },
  ])('says the $tab tab needs a connection, never zeros', async ({ title }) => {
    await openAnalytics({ server: failed });

    openTab(title());

    expect(screen.getByText(t('pantryAnalytics.offlineTitle'))).toBeTruthy();
  });
});

describe('without an account', () => {
  it('says the charts need one, and offers to create it', async () => {
    useStore.setState({ apiReachable: false });
    await openAnalytics({
      server: server =>
        READS.reduce(
          (refusing, read) => refusing.fails(read, new Error('offline')),
          server,
        ),
    });
    act(() => seedDevice(aDeviceProfile()));

    expect(
      screen.getByText(t('pantryAnalytics.needsAccountTitle')),
    ).toBeVisible();
    expect(screen.getByText(t('withoutAccount.create'))).toBeVisible();
  });
});

describe('waste', () => {
  it('shows how much was wasted, and at what rate', async () => {
    await openAnalytics();

    openTab(t('pantryAnalytics.tabWaste'));

    expect(screen.getByText('5')).toBeTruthy();
    expect(screen.getByText('10.5%')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
  });

  it('shows the value lost in each currency apart, never added together', async () => {
    await openAnalytics({
      wasteAnswer: waste({
        valueByCurrency: [spent(12.5, 'USD'), spent(3.1, 'EUR')],
      }),
    });

    openTab(t('pantryAnalytics.tabWaste'));

    expect(screen.getByText('$12.50 · €3.10')).toBeTruthy();
  });

  it('shows an unknown value lost, never zero, when nothing wasted was costed', async () => {
    await openAnalytics();

    openTab(t('pantryAnalytics.tabWaste'));

    expect(screen.getByText(UNKNOWN_AMOUNT)).toBeTruthy();
  });

  it('names what each top wasted item cost', async () => {
    await openAnalytics({
      wasteAnswer: waste({
        topWastedItems: [
          { itemName: 'Milk', count: 2, valueByCurrency: [spent(4, 'USD')] },
        ],
      }),
    });

    openTab(t('pantryAnalytics.tabWaste'));

    expect(screen.getByText(/\$4\.00/)).toBeTruthy();
  });

  // The server states an item once per unit it was tracked in; a row is an item.
  it('adds one item wasted from stacks in two units into one row', async () => {
    await openAnalytics({
      wasteAnswer: waste({
        topWastedItems: [
          {
            itemId: 'milk',
            itemName: 'Milk',
            count: 2,
            unit: namedUnit('l'),
            valueByCurrency: [spent(4, 'USD')],
          },
          {
            itemId: 'milk',
            itemName: 'Milk',
            count: 1,
            unit: namedUnit('cup'),
            valueByCurrency: [spent(1, 'USD')],
          },
        ],
      }),
    });

    openTab(t('pantryAnalytics.tabWaste'));

    expect(screen.getAllByText('Milk')).toHaveLength(1);
    expect(screen.getByText(/\$5\.00/)).toBeTruthy();
  });
});

describe('the ledger', () => {
  it('shows each movement, and the net change', async () => {
    await openAnalytics({
      ledgerAnswer: ledger({
        summary: {
          totalAdded: inGrams(100),
          netQuantity: inGrams(-8),
          additionCount: 50,
          consumptionCount: 40,
        },
      }),
    });

    openTab(t('pantryAnalytics.tabLedger'));

    expect(screen.getByText('100 g')).toBeTruthy();
    expect(screen.getByText('-8 g')).toBeTruthy();
    expect(screen.getByText('50')).toBeTruthy();
    expect(screen.getByText('40')).toBeTruthy();
  });

  it('reads the ledger again by a picked period', async () => {
    const server = await openAnalytics();
    openTab(t('pantryAnalytics.tabLedger'));

    fireEvent.press(screen.getByText(t('labels.monthly')));
    await server.answered(GetPantryLedgerAnalyticsDocument, 2);

    expect(
      server.requestsFor(GetPantryLedgerAnalyticsDocument).at(-1),
    ).toMatchObject({ granularity: 'MONTHLY' });
  });

  // `periodLabel` is the API's bucket key, formatted as a local date; the
  // ledger reads weekly until a period is picked.
  it.each<{ by: string; picked?: () => string; label: string; shown: string }>([
    { by: 'week', label: '2024-01-08', shown: 'Jan 8' },
    {
      by: 'month',
      picked: () => t('labels.monthly'),
      label: '2024-01',
      shown: 'Jan 2024',
    },
  ])('labels each period by its $by', async ({ picked, label, shown }) => {
    const period = {
      periodLabel: label,
      additionCount: 5,
      consumptionCount: 3,
      wasteCount: 1,
    };
    const server = await openAnalytics({
      ledgerAnswer: ledger({ periodData: [period] }),
    });
    openTab(t('pantryAnalytics.tabLedger'));
    if (picked) {
      fireEvent.press(screen.getByText(picked()));
      await server.answered(GetPantryLedgerAnalyticsDocument, 2);
    }

    expect(screen.getByText(shown)).toBeTruthy();
    expect(screen.queryByText(label)).toBeNull();
  });

  it('lists the latest seven periods, the latest last', async () => {
    const weeks = ['01', '08', '15', '22', '29'].map(day => `2024-01-${day}`);
    weeks.push('2024-02-05', '2024-02-12', '2024-02-19');
    await openAnalytics({
      ledgerAnswer: ledger({
        periodData: weeks.map(periodLabel => ({
          periodLabel,
          additionCount: 5,
          consumptionCount: 3,
          wasteCount: 1,
        })),
      }),
    });

    openTab(t('pantryAnalytics.tabLedger'));

    const listed = screen.getAllByText(/^(Jan|Feb) \d+$/);
    expect(listed).toHaveLength(7);
    expect(listed[0]).toHaveTextContent('Jan 8');
    expect(listed[6]).toHaveTextContent('Feb 19');
  });

  it('reads each quantity as the formatter does', async () => {
    await openAnalytics({
      ledgerAnswer: ledger({
        summary: {
          totalAdded: inGrams(1.25),
          totalConsumed: inGrams(3.14159),
          totalWasted: inGrams(0.33333334),
          netQuantity: inGrams(-177.4412),
          additionsByUnit: [{ totalQuantity: inGrams(1500), count: 3 }],
        },
      }),
    });

    openTab(t('pantryAnalytics.tabLedger'));

    expect(screen.getByText('1.25 g')).toBeTruthy();
    expect(screen.getByText('3.142 g')).toBeTruthy();
    expect(screen.getByText('0.333 g')).toBeTruthy();
    expect(screen.getByText('-177.441 g')).toBeTruthy();
    expect(screen.getByText(t('pantryAnalytics.additionsByUnit'))).toBeTruthy();
    expect(screen.getByText('1.5 kg')).toBeTruthy();
  });

  it('counts the movements over mixed units, whose amounts do not add', async () => {
    await openAnalytics({
      ledgerAnswer: ledger({
        summary: {
          totalAdded: null,
          totalConsumed: null,
          totalWasted: null,
          netQuantity: null,
          additionCount: 3,
          consumptionCount: 2,
        },
      }),
    });

    openTab(t('pantryAnalytics.tabLedger'));

    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.queryByText(t('pantryAnalytics.netChange'))).toBeNull();
    expect(screen.queryByText(UNKNOWN_AMOUNT)).toBeNull();
  });

  describe('what it cost', () => {
    const openCosts = async (costs: Costs | null) => {
      await openAnalytics({
        ledgerAnswer: ledger({
          costAnalytics: costs && { costByStore: [], ...costs },
        }),
      });
      openTab(t('pantryAnalytics.tabLedger'));
    };
    const avgCostPerUnit = () => t('labels.avgCostPerUnit');
    const perUnit = (unit: string) => t('pantryAnalytics.perUnit', { unit });

    it('shows a spend in two currencies as two amounts, never one total', async () => {
      await openCosts({
        totalSpentByCurrency: [spent(45.99, 'USD'), spent(12, 'EUR')],
        averageUnitCosts: [],
      });

      expect(screen.getByText('$45.99 · €12.00')).toBeTruthy();
    });

    it('shows an unknown spend, never zero, when nothing was costed', async () => {
      await openCosts({ totalSpentByCurrency: [], averageUnitCosts: [] });

      expect(screen.getByText(UNKNOWN_AMOUNT)).toBeTruthy();
      expect(screen.queryByText(avgCostPerUnit())).toBeNull();
    });

    it('shows the one average on a card that names its unit', async () => {
      await openCosts({
        totalSpentByCurrency: [spent(45.99, 'USD')],
        averageUnitCosts: [unitCost(4.6, 'USD', 'kg')],
      });

      expect(screen.getAllByText(avgCostPerUnit())).toHaveLength(1);
      expect(screen.getByText('$4.60')).toBeTruthy();
      expect(screen.getByText(perUnit('kg'))).toBeTruthy();
    });

    // A kilogram and a piece do not average: no single figure on a card.
    it('lists several averages apart, each with its unit, instead of one card', async () => {
      await openCosts({
        totalSpentByCurrency: [spent(45.99, 'USD')],
        averageUnitCosts: [
          unitCost(4.6, 'USD', 'kg'),
          unitCost(0.5, 'USD', 'pc'),
        ],
      });

      expect(screen.getAllByText(avgCostPerUnit())).toHaveLength(1);
      expect(screen.getAllByText('$4.60')).toHaveLength(1);
      expect(screen.getByText('$0.50')).toBeTruthy();
      expect(screen.getByText(perUnit('pc'))).toBeTruthy();
    });
  });
});

describe('with budget & prices off', () => {
  it('shows no spend or cost in the ledger, and still its movements', async () => {
    await openAnalytics({
      pricesOn: false,
      ledgerAnswer: ledger({
        summary: { additionCount: 50 },
        costAnalytics: {
          costByStore: [],
          totalSpentByCurrency: [spent(45.99, 'USD')],
          averageUnitCosts: [unitCost(4.6, 'USD', 'kg')],
        },
      }),
    });

    openTab(t('pantryAnalytics.tabLedger'));

    expect(screen.queryByText(t('labels.totalSpent'))).toBeNull();
    expect(screen.queryByText(/45\.99|4\.60/)).toBeNull();
    expect(screen.getByText('50')).toBeTruthy();
  });

  it('shows no value lost in the waste tab, and still what was wasted', async () => {
    await openAnalytics({
      pricesOn: false,
      wasteAnswer: waste({
        valueByCurrency: [spent(12.5, 'USD')],
        topWastedItems: [
          { itemName: 'Milk', count: 2, valueByCurrency: [spent(4, 'USD')] },
        ],
      }),
    });

    openTab(t('pantryAnalytics.tabWaste'));

    expect(screen.queryByText(t('pantryAnalytics.estValueLost'))).toBeNull();
    expect(screen.queryByText(/\$/)).toBeNull();
    expect(screen.getByText(/Milk/)).toBeTruthy();
  });
});
