import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  aHome,
  noHomes,
  type HomeMemberSeed,
} from '#/test-utils/builders/home';
import { namesConnection } from '#/test-utils/builders/itemNames';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { inLanguage } from '#/test-utils/inLanguage';
import { translateIn } from '#i18n';
import { useStore } from '#store';
import { ProductDietaryAlertsDocument } from '../useProductDietaryAlerts.generated';
import { useProductDietaryAlerts } from '../useProductDietaryAlerts';

const t = translateIn('barcode');

/** The person, signed in, and their home, where Tani and `others` are members. */
const HOUSEHOLD = (others: readonly HomeMemberSeed[] = []): Seed[] => [
  anAccount({ id: 'user-1' }),
  aHome({
    id: 'home-1',
    members: [{ userId: 'u-tani', name: 'Tani' }, ...others],
  }),
];

/** The viewer's own membership, and Tani's, as `aHome` keys them. */
const ME = 'member-home-1';
const TANI = 'member-home-1-u-tani';

const restriction = (
  id: string,
  kind: {
    diet?: 'VEGAN';
    intolerance?: 'PEANUT';
    religiousDiet?: 'HALAL';
  },
  severity: 'ALLERGY' | 'PREFERENCE',
) => ({
  id,
  diet: kind.diet ?? null,
  intolerance: kind.intolerance ?? null,
  healthGoal: null,
  religiousDiet: kind.religiousDiet ?? null,
  item: null,
  severity,
});

/** A server that finds the granola meets Tani's peanut allergy and my diets. */
const alerting = () =>
  new EdgeServer().answers(ProductDietaryAlertsDocument, {
    item: {
      id: 'granola',
      dietaryAlerts: [
        {
          state: 'CONTAINS',
          membership: { id: TANI },
          restriction: restriction(
            'r-peanut',
            { intolerance: 'PEANUT' },
            'ALLERGY',
          ),
        },
        {
          state: 'MAY_CONTAIN',
          membership: { id: ME },
          restriction: restriction('r-vegan', { diet: 'VEGAN' }, 'PREFERENCE'),
        },
        // Only its owner is ever alerted on a religious diet.
        {
          state: 'CONTAINS',
          membership: { id: ME },
          restriction: restriction(
            'r-halal',
            { religiousDiet: 'HALAL' },
            'PREFERENCE',
          ),
        },
      ],
      dietaryAlternatives: [
        {
          id: 'oat-granola',
          name: 'Oat Granola',
          displayNamesConnection: namesConnection({ es: 'Granola de avena' }),
          imageUrl: null,
          primaryUpc: '012345678905',
        },
      ],
    },
  });

const nothingMet = () =>
  new EdgeServer().answers(ProductDietaryAlertsDocument, {
    item: { id: 'granola', dietaryAlerts: [], dietaryAlternatives: [] },
  });

const checking = (server: EdgeServer, seed: Seed[] = HOUSEHOLD()) =>
  renderHookOnDevice(() => useProductDietaryAlerts('granola'), {
    link: server.link,
    seed,
  });

const goOffline = () => {
  act(() => {
    useStore.setState({ isOnline: false, apiReachable: false });
  });
};

beforeEach(() => {
  useStore.setState({ isOnline: true, apiReachable: true });
});

describe("a product's household check", () => {
  it('words each alert from its restriction, the person as You, with what meets none', async () => {
    const server = alerting();
    const { result } = checking(server);
    await server.answered(ProductDietaryAlertsDocument);

    expect(server.requestsFor(ProductDietaryAlertsDocument)).toEqual([
      { itemId: 'granola', homeId: 'home-1' },
    ]);
    expect(result.current.check).toBe('checked');
    expect(result.current.alerts).toEqual([
      {
        id: 'r-peanut',
        memberName: 'Tani',
        what: t('recipes.intolerance.PEANUT'),
        state: 'CONTAINS',
        severity: 'ALLERGY',
        isDiet: false,
      },
      {
        id: 'r-vegan',
        memberName: t('homeDetail.youLabel'),
        what: t('labels.vegan'),
        state: 'MAY_CONTAIN',
        severity: 'PREFERENCE',
        isDiet: true,
      },
      {
        id: 'r-halal',
        memberName: t('homeDetail.youLabel'),
        what: t('recipes.religiousDiet.HALAL'),
        state: 'CONTAINS',
        severity: 'PREFERENCE',
        isDiet: true,
      },
    ]);
    expect(result.current.alternatives).toEqual([
      {
        id: 'oat-granola',
        name: 'Oat Granola',
        imageUrl: null,
        primaryUpc: '012345678905',
      },
    ]);
    await inLanguage('es', () => {
      expect(result.current.alternatives).toMatchObject([
        { name: 'Granola de avena' },
      ]);
    });
  });

  it('marks an earlier answer as possibly out of date once offline', async () => {
    const server = alerting();
    const { result } = checking(server);
    await server.answered(ProductDietaryAlertsDocument);

    goOffline();

    expect(result.current.check).toBe('stale');
    expect(result.current.alerts).toHaveLength(3);
  });

  it('says it could not check, never "nothing found", offline with no answer', () => {
    useStore.setState({ isOnline: false, apiReachable: false });
    const { result } = checking(new EdgeServer());

    expect(result.current.check).toBe('unchecked');
    expect(result.current.alerts).toEqual([]);
    expect(result.current.caveat).toBe(false);
  });

  it('says the check failed, not that it needs a connection, online', async () => {
    const server = new EdgeServer().fails(
      ProductDietaryAlertsDocument,
      new Error('boom'),
    );
    const { result } = checking(server);
    expect(result.current.check).toBe('loading');
    expect(result.current.caveat).toBe(false);
    await server.answered(ProductDietaryAlertsDocument);

    expect(result.current.check).toBe('failed');
    expect(result.current.alerts).toEqual([]);
    expect(result.current.caveat).toBe(false);
  });

  it('checks nothing without a home', () => {
    const server = alerting();
    const { result } = checking(server, [anAccount({ id: 'user-1' }), noHomes]);

    expect(result.current.check).toBe('none');
    expect(server.requestsFor(ProductDietaryAlertsDocument)).toEqual([]);
  });
});

// The label caveat: the app never calls a product safe.
describe('the label caveat', () => {
  it.each<[string, () => EdgeServer, Seed[], boolean]>([
    ['shows beside an alert', alerting, HOUSEHOLD(), true],
    [
      'shows for a product that met nothing while a restriction is in play',
      nothingMet,
      HOUSEHOLD([
        {
          userId: 'u-sam',
          name: 'Sam',
          restrictions: [{ id: 'r-dairy', intolerance: 'DAIRY' }],
        },
      ]),
      true,
    ],
    [
      'shows while it is not yet known whether a restriction is in play',
      nothingMet,
      [anAccount({ id: 'user-1', held: false }), aHome({ id: 'home-1' })],
      true,
    ],
    [
      'is absent when no restriction anywhere can alert',
      nothingMet,
      HOUSEHOLD(),
      false,
    ],
  ])('%s', async (_name, server, seed, shown) => {
    const answering = server();
    const { result } = checking(answering, seed);
    await answering.answered(ProductDietaryAlertsDocument);

    expect(result.current.check).toBe('checked');
    expect(result.current.caveat).toBe(shown);
  });
});
