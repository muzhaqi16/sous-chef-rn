import { act } from '@testing-library/react-native';
import type { MembershipRole } from '#graphql/generated/schemaTypes';
import { aHome } from '#/test-utils/builders/home';
import { aMealPlan, aPlannedMeal } from '#/test-utils/builders/mealPlan';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { useStore } from '#store';
import { Telemetry } from '#services/telemetry';
import { emitTutorialEvent } from '#domain/tutorialEvents';
import { suppressFeatureHintsForE2E } from '#hooks/settings/useFeatureHint';
import { GettingStartedDocument } from '../useGettingStarted.generated';
import { useGettingStarted } from '../useGettingStarted';

const NEW = '2026-12-01T10:00:00Z';
const OLD = '2026-01-01T10:00:00Z';

const signIn = (createdAt: string) =>
  act(() => {
    useStore.setState({
      user: {
        id: 'user-1',
        email: 'new@example.com',
        isEmailVerified: true,
        isOnboarded: true,
        createdAt,
      },
      selectedHomeId: 'h1',
      gettingStarted: {},
    });
  });

/** The server stating how many recipes the account has cooked. */
const cooked = (count = 0) =>
  new EdgeServer().answers(GettingStartedDocument, {
    me: { id: 'user-1', cookingStats: { totalRecipesCooked: count } },
  });

/** A plan of the selected home holding a meal, as the feed lands it. */
const planAMeal = () =>
  seedDevice(
    aMealPlan({
      id: 'plan-1',
      homeId: 'h1',
      meals: [aPlannedMeal({ id: 'mpi-1' })],
    }),
  );

const renderCard = (
  pantryItemCount: number | null = 0,
  {
    server = cooked(),
    role,
  }: { server?: EdgeServer; role?: MembershipRole } = {},
) => {
  // The count Today passes, which a case changes before rendering again.
  const counted = { value: pantryItemCount };
  const rendered = renderHookOnDevice(
    () => useGettingStarted({ pantryItemCount: counted.value }),
    { seed: [aHome({ id: 'h1', role })], link: server.link },
  );
  return {
    ...rendered,
    /** Today renders again with the pantry holding `count`. */
    countsAgain: (count: number) => {
      counted.value = count;
      rendered.rerender(undefined);
    },
    /** The account's read has answered. */
    answered: () => server.answered(GettingStartedDocument),
  };
};

const doneOf = (card: ReturnType<typeof useGettingStarted>['card']) =>
  Object.fromEntries((card?.items ?? []).map(item => [item.id, item.done]));

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useGettingStarted', () => {
  it('A new account: the four items in order, with how many are done', async () => {
    signIn(NEW);
    const { result, answered } = renderCard();

    await answered();
    expect(result.current.card?.items.map(item => item.id)).toEqual([
      'stock',
      'shop',
      'cook',
      'plan',
    ]);
    expect(result.current.card?.doneCount).toBe(0);
  });

  it('An existing user updates the app: no card', () => {
    signIn(OLD);

    const { result } = renderCard();

    expect(result.current.card).toBeNull();
  });

  it('A member who may not add to the pantry: no stock or shop item', () => {
    signIn(NEW);

    const { result } = renderCard(0, { role: 'GUEST' });

    expect(result.current.card?.items.map(item => item.id)).toEqual([
      'cook',
      'plan',
    ]);
  });

  it('Staples picked in onboarding: stocking is already done', () => {
    signIn(NEW);

    const { result } = renderCard(3);

    expect(doneOf(result.current.card).stock).toBe(true);
  });

  it('Done without the guide, or on another phone: planning and cooking tick from the account', async () => {
    signIn(NEW);
    planAMeal();

    const { result, answered } = renderCard(0, { server: cooked(1) });

    await answered();
    expect(doneOf(result.current.card).plan).toBe(true);
    expect(doneOf(result.current.card).cook).toBe(true);
  });

  it('counts each item done once in the funnel', () => {
    signIn(NEW);

    const { countsAgain } = renderCard(3);
    countsAgain(4);

    expect(
      jest
        .mocked(Telemetry.trackEvent)
        .mock.calls.filter(([name]) => name === 'getting_started_item_done'),
    ).toEqual([['getting_started_item_done', { item: 'stock' }]]);
  });

  it('ticks shopping once a bought item is moved to the pantry', async () => {
    signIn(NEW);
    const { result } = renderCard();

    act(() => emitTutorialEvent('list.movedToPantry'));

    expect(doneOf(result.current.card).shop).toBe(true);
  });

  it('Offline on Today: a done item stays done with nothing read', () => {
    signIn(NEW);
    act(() => useStore.getState().markGettingStartedDone('user-1', ['stock']));

    const { result } = renderCard(null);

    expect(doneOf(result.current.card).stock).toBe(true);
  });

  it('Hiding the card: gone, including after a restart', () => {
    signIn(NEW);
    const first = renderCard();

    act(() => first.result.current.hide());
    expect(first.result.current.card).toBeNull();
    first.unmount();

    expect(renderCard().result.current.card).toBeNull();
  });

  it('The last item: the card says so once, then does not appear again', () => {
    signIn(NEW);
    act(() =>
      useStore.getState().markGettingStartedDone('user-1', ['shop', 'cook']),
    );
    planAMeal();
    const first = renderCard(4);

    expect(first.result.current.card?.allDone).toBe(true);
    first.unmount();

    expect(useStore.getState().gettingStarted['user-1']?.retired).toBe(true);
    expect(renderCard(4).result.current.card).toBeNull();
  });

  // Last: the suppression lasts for the process.
  it('stays out of the way of a Detox run', () => {
    signIn(NEW);
    suppressFeatureHintsForE2E();

    expect(renderCard().result.current.card).toBeNull();
  });
});
