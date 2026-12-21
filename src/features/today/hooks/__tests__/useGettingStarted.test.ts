import { act } from '@testing-library/react-native';
import type { MembershipRole } from '#graphql/generated/schemaTypes';
import { anAccount } from '#/test-utils/builders/account';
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
import {
  GETTING_STARTED_HIDDEN,
  stepKey,
} from '#entities/account/domain/tutorialProgress';
import { GettingStartedDocument } from '../useGettingStarted.generated';
import { useGettingStarted } from '../useGettingStarted';

const NEW = '2026-12-01T10:00:00Z';
const OLD = '2026-01-01T10:00:00Z';

/** The account, signed up at `signedUp`, its tutorial keys `keys`. */
const theAccount = (signedUp: string, keys: readonly string[] = []) =>
  anAccount({
    id: 'user-1',
    createdAt: signedUp,
    settings: { tutorialProgressKeys: [...keys] },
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
    signedUp = NEW,
    keys,
    again = false,
  }: {
    server?: EdgeServer;
    role?: MembershipRole;
    signedUp?: string;
    /** The account's tutorial keys; none unless said. */
    keys?: readonly string[];
    /** The app opens again over what the device holds. */
    again?: boolean;
  } = {},
) => {
  // The count Today passes, which a case changes before rendering again.
  const counted = { value: pantryItemCount };
  const rendered = renderHookOnDevice(
    () => useGettingStarted({ pantryItemCount: counted.value }),
    {
      seed: again
        ? []
        : [theAccount(signedUp, keys), aHome({ id: 'h1', role })],
      link: server.link,
    },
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
  useStore.setState({ selectedHomeId: 'h1' });
});

describe('useGettingStarted', () => {
  it('A new account: the four items in order, with how many are done', async () => {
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
    const { result } = renderCard(0, { signedUp: OLD });

    expect(result.current.card).toBeNull();
  });

  it('A member who may not add to the pantry: no stock or shop item', () => {
    const { result } = renderCard(0, { role: 'GUEST' });

    expect(result.current.card?.items.map(item => item.id)).toEqual([
      'cook',
      'plan',
    ]);
  });

  it('Staples picked in onboarding: stocking is already done', () => {
    const { result } = renderCard(3);

    expect(doneOf(result.current.card).stock).toBe(true);
  });

  it('Done without the guide, or on another phone: planning and cooking tick from the account', async () => {
    planAMeal();

    const { result, answered } = renderCard(0, { server: cooked(1) });

    await answered();
    expect(doneOf(result.current.card).plan).toBe(true);
    expect(doneOf(result.current.card).cook).toBe(true);
  });

  it('counts each item done once in the funnel, however it was seen done', async () => {
    const server = cooked(1).holds(GettingStartedDocument);
    const { countsAgain, answered } = renderCard(3, { server });
    countsAgain(4);
    act(() => emitTutorialEvent('recipe.cooked'));
    act(() => emitTutorialEvent('list.movedToPantry'));
    act(() => emitTutorialEvent('list.movedToPantry'));

    // The account counts the same recipe.
    await act(() => server.release(GettingStartedDocument));
    await answered();

    expect(
      jest
        .mocked(Telemetry.trackEvent)
        .mock.calls.filter(([name]) => name === 'getting_started_item_done'),
    ).toEqual([
      ['getting_started_item_done', { item: 'stock' }],
      ['getting_started_item_done', { item: 'cook' }],
      ['getting_started_item_done', { item: 'shop' }],
    ]);
  });

  it('ticks shopping once a bought item is moved to the pantry', async () => {
    const { result } = renderCard();

    act(() => emitTutorialEvent('list.movedToPantry'));

    expect(doneOf(result.current.card).shop).toBe(true);
  });

  it('ticks cooking once a recipe is cooked, with no server to count it', () => {
    const { result } = renderCard(0, {
      server: new EdgeServer().fails(
        GettingStartedDocument,
        new Error('Network request failed'),
      ),
    });

    act(() => emitTutorialEvent('recipe.cooked'));

    expect(doneOf(result.current.card).cook).toBe(true);
  });

  it('Offline on Today: a done item stays done with nothing read', () => {
    const { result } = renderCard(null, { keys: [stepKey('stock')] });

    expect(doneOf(result.current.card).stock).toBe(true);
  });

  it('Hiding the card: gone, including after a restart', () => {
    const first = renderCard();

    act(() => first.result.current.hide());
    expect(first.result.current.card).toBeNull();
    first.unmount();

    expect(renderCard(0, { again: true }).result.current.card).toBeNull();
  });

  it('Hidden on another phone: the card goes here too', () => {
    const { result } = renderCard();
    expect(result.current.card).not.toBeNull();

    act(() => {
      seedDevice(theAccount(NEW, [GETTING_STARTED_HIDDEN]));
    });

    expect(result.current.card).toBeNull();
  });

  it('The last item: the card says so once, then does not appear again', () => {
    planAMeal();
    const first = renderCard(4, { keys: [stepKey('shop'), stepKey('cook')] });

    expect(first.result.current.card?.allDone).toBe(true);
    first.unmount();

    expect(renderCard(4, { again: true }).result.current.card).toBeNull();
  });

  // Last: the suppression lasts for the process.
  it('stays out of the way of a Detox run', () => {
    suppressFeatureHintsForE2E();

    expect(renderCard().result.current.card).toBeNull();
  });
});
