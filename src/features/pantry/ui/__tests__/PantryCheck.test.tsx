import { act, screen, userEvent } from '@testing-library/react-native';
import { PANTRY_ACCURACIES } from '#domain/pantryCheck';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { FeatureFlagName } from '#graphql/generated/schemaTypes';
import {
  startTutorialSession,
  tutorialSession,
} from '#hooks/app/tutorialSession';
import { translateIn } from '#i18n';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { useStore } from '#store';
import { useReviewPromptStore } from '#store/reviewPromptStore';
import { motion } from '#theme/motion';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  queueDrained,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { counted } from '#/test-utils/countedEvents';
import { RecordPantryAccuracyDocument } from '../../hooks/useRecordPantryAccuracy.generated';
import { PantryCheck } from '../PantryCheck';
import { THANKS_MS } from '#features/pantry/hooks/usePantryCheck';

const t = translateIn('pantry');

const DAY_MS = 86_400_000;
const daysAgo = (days: number) => Date.now() - days * DAY_MS;

interface Visit {
  /** Days the home has been kept. */
  homeAge?: number;
  /** Stacks in its pantry. */
  stacks?: number;
  /** The server has the check on for this account. */
  isEnabled?: boolean;
}

let server = new EdgeServer();

/** Today's place for the question, for a home it may be asked of unless said. */
async function open({
  homeAge = 14,
  stacks = 10,
  isEnabled = true,
}: Visit = {}) {
  server = new EdgeServer()
    .answers(MyFeatureFlagsDocument, {
      me: {
        id: 'user-1',
        featureFlags: [{ flag: FeatureFlagName.PantryCheck, isEnabled }],
      },
    })
    .answers(RecordPantryAccuracyDocument, {
      recordPantryAccuracy: { __typename: 'RecordPantryAccuracyPayload' },
    });
  renderOnDevice(<PantryCheck isFocused />, {
    seed: [
      anAccount({ id: 'user-1' }),
      aHome({
        id: 'h1',
        createdAt: new Date(daysAgo(homeAge)).toISOString(),
        pantries: ['p1'],
      }),
      aPantry({
        id: 'p1',
        homeId: 'h1',
        items: Array.from({ length: stacks }, (_, index) =>
          aPantryItem({ id: `stack-${index}` }),
        ),
      }),
    ],
    link: server.link,
    realLinks: true,
    layout: { x: 0, y: 0, width: 350, height: 120 },
  });
  await server.answered(MyFeatureFlagsDocument);
}

const question = () => screen.queryByText(t('pantryCheck.title'));
const thanks = () => screen.queryByText(t('pantryCheck.thanks'));
const sent = () => server.requestsFor(RecordPantryAccuracyDocument);

const pass = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

/** Presses on the fake clock, which the card then leaves on. */
const press = (testID: string) => {
  jest.useFakeTimers();
  return userEvent
    .setup({ advanceTimers: jest.advanceTimersByTime })
    .press(screen.getByTestId(testID));
};

beforeEach(() => {
  jest.clearAllMocks();
  startTutorialSession();
  useStore.setState({
    pantryChecks: {},
    userConsent: true,
    isOnline: true,
    apiReachable: true,
  });
  useReviewPromptStore.setState({ lastRequestedAt: null });
});

afterEach(() => {
  jest.useRealTimers();
});

it.each(PANTRY_ACCURACIES)(
  'sends %s once, thanks the person and leaves',
  async accuracy => {
    await open();
    expect(question()).toBeVisible();
    expect(counted('pantry_check_shown')).toHaveLength(1);

    await press(pantryTestIDs.pantryCheckAnswer(accuracy));

    expect(question()).toBeNull();
    expect(thanks()).toBeVisible();
    await pass(THANKS_MS);
    await pass(motion.timing.STANDARD);
    expect(thanks()).toBeNull();
    jest.useRealTimers();
    await queueDrained();
    expect(sent()).toEqual([{ input: { homeId: 'h1', accuracy } }]);
    expect(counted('pantry_check_answered')).toEqual([{ answer: accuracy }]);
  },
);

it('keeps an answer given offline, and sends it once on reconnecting', async () => {
  await open();
  act(() => {
    useStore.setState({ isOnline: false, apiReachable: null });
  });

  await press(pantryTestIDs.pantryCheckAnswer('CLOSE'));
  expect(thanks()).toBeVisible();
  jest.useRealTimers();
  expect(sent()).toEqual([]);

  act(() => {
    useStore.setState({ isOnline: true, apiReachable: true });
  });
  await queueDrained();
  expect(sent()).toEqual([{ input: { homeId: 'h1', accuracy: 'CLOSE' } }]);
});

it('goes at "Not now", sending nothing', async () => {
  await open();

  await press(pantryTestIDs.pantryCheckNotNow);
  await pass(motion.timing.STANDARD);

  expect(question()).toBeNull();
  expect(thanks()).toBeNull();
  expect(sent()).toEqual([]);
  expect(counted('pantry_check_dismissed')).toHaveLength(1);
});

const askedBefore = (settledDaysAgo: number) => () =>
  useStore.setState({
    pantryChecks: {
      'user-1': {
        shownAt: daysAgo(settledDaysAgo),
        settledAt: daysAgo(settledDaysAgo),
      },
    },
  });

const NOTHING = () => undefined;

it.each<[string, Visit, () => void]>([
  ['of a home two weeks old with ten items', {}, NOTHING],
  ['of an account last asked 30 days ago', {}, askedBefore(30)],
])('asks %s', async (_when, visit, before) => {
  before();
  await open(visit);

  expect(question()).toBeVisible();
});

it.each<[string, Visit, () => void]>([
  ['of a newer home', { homeAge: 12 }, NOTHING],
  ['of a pantry with few items', { stacks: 9 }, NOTHING],
  ['while the server has it off', { isEnabled: false }, NOTHING],
  [
    'without usage data shared',
    {},
    () => useStore.setState({ userConsent: false }),
  ],
  ['of an account that answered in the last 30 days', {}, askedBefore(29)],
  [
    'of an account that left it unanswered in the last 30 days',
    {},
    () =>
      useStore.setState({
        pantryChecks: { 'user-1': { shownAt: daysAgo(29), settledAt: null } },
      }),
  ],
  [
    'in a session another prompt has asked in',
    {},
    () => tutorialSession.claimUnprompted('user-1', 'a_tip'),
  ],
  [
    'in a session the person took a guide in',
    {},
    () => tutorialSession.startGuide('a_guide'),
  ],
  [
    'within a day of asking for a rating',
    {},
    () => useReviewPromptStore.setState({ lastRequestedAt: daysAgo(0.5) }),
  ],
])('asks nothing %s', async (_when, visit, before) => {
  before();
  await open(visit);

  expect(question()).toBeNull();
  expect(counted('pantry_check_shown')).toEqual([]);
});
