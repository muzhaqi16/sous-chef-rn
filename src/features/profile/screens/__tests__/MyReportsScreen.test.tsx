import React from 'react';
import { FlashList } from '@shopify/flash-list';
import { act, screen, within } from '@testing-library/react-native';
import {
  recordMock,
  renderWithApollo,
  type MockDataFor,
} from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import {
  ModerationContentType,
  ReportType,
  ReviewSubmissionStatus,
  SyncScopeKind,
} from '#graphql/generated/schemaTypes';
import {
  dropReplicaForSeeds,
  holdScopes,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { landRecipes, recipeRow } from '#/test-utils/fixtures/recipeFixtures';
import { formatShortDate } from '#utils/formatters/date';
import { profileTestIDs } from '#features/profile/testIDs';
import { MyReviewSubmissionsDocument } from '../useMyReports.generated';
import { MyReportsScreen } from '../MyReportsScreen';

// Its repeating diagnostics timer never drains: 0 is the hook's own off switch.
jest.mock('#hooks/performance/useFlashListPerformance', () => {
  const actual = jest.requireActual(
    '#hooks/performance/useFlashListPerformance',
  );
  return {
    ...actual,
    useFlashListPerformance: (list: unknown, options: object) =>
      actual.useFlashListPerformance(list, { ...options, reportInterval: 0 }),
  };
});

jest.mock('#hooks/navigation/useAppNavigation');

type Page = MockDataFor<typeof MyReviewSubmissionsDocument>;
type Submission = NonNullable<
  NonNullable<
    NonNullable<NonNullable<Page['me']>['reviewSubmissionsConnection']>['edges']
  >[number]
>['node'];

const SENT_AT = '2026-10-03T09:00:00.000Z';

const page = (
  submissions: Submission[],
  endCursor: string | null = null,
): Page => ({
  me: {
    id: 'user-1',
    reviewSubmissionsConnection: {
      edges: submissions.map(node => ({
        node: { sentAt: SENT_AT, senderNote: null, reviewNote: null, ...node },
      })),
      pageInfo: { hasNextPage: endCursor !== null, endCursor },
    },
  },
});

const SUBMISSIONS: Submission[] = [
  {
    __typename: 'UserReportSubmission',
    id: 'recipe-report',
    status: ReviewSubmissionStatus.Pending,
    report: {
      type: ReportType.Spam,
      contentType: ModerationContentType.Recipe,
    },
    reportedUser: { displayName: 'Sam' },
    recipe: { name: 'Easy Fruit Pie' },
  },
  {
    __typename: 'UserReportSubmission',
    id: 'profile-report',
    status: ReviewSubmissionStatus.Accepted,
    report: {
      type: ReportType.Impersonation,
      contentType: ModerationContentType.Profile,
    },
    reportedUser: { displayName: 'Sam' },
    recipe: null,
  },
  {
    __typename: 'ItemSuggestionSubmission',
    id: 'edit',
    status: ReviewSubmissionStatus.Declined,
    senderNote: 'The net weight on the label is 16 oz',
    reviewNote: 'The label we hold says 10 oz',
    item: { name: 'Roasted Garlic Hummus' },
  },
  {
    __typename: 'ItemPhotoSubmission',
    id: 'photo',
    status: ReviewSubmissionStatus.InReview,
    item: { name: 'Deviled Egg Sandwich' },
    photo: { url: 'https://cdn.test/photo.jpg', variants: [] },
  },
  {
    __typename: 'ItemReportSubmission',
    id: 'item-report',
    status: ReviewSubmissionStatus.Declined,
    senderNote: 'Wrong brand',
    item: { name: 'Whole Milk' },
    photo: null,
  },
];

const row = (id: string) =>
  within(screen.getByTestId(profileTestIDs.reportRow(id)));

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('MyReportsScreen', () => {
  it('shows each thing sent for review: what, why, when, and where it stands', async () => {
    renderWithApollo(<MyReportsScreen />, {
      operationMocks: [
        recordMock(MyReviewSubmissionsDocument, { data: page(SUBMISSIONS) })
          .mock,
      ],
    });

    await drainTimers();
    expect(
      screen.getByTestId(profileTestIDs.reportRow('recipe-report')),
    ).toBeTruthy();
    const sent = `Sent ${formatShortDate(new Date(SENT_AT))}`;
    const expected: Array<[string, ...string[]]> = [
      [
        'recipe-report',
        'Easy Fruit Pie',
        'Recipe report · Spam',
        'Waiting for review',
      ],
      ['profile-report', 'Sam', 'Profile report · Impersonation', 'Upheld'],
      [
        'edit',
        'Roasted Garlic Hummus',
        'Suggested edit',
        'The net weight on the label is 16 oz',
        "Reviewer's note: The label we hold says 10 oz",
        'Declined',
      ],
      ['photo', 'Deviled Egg Sandwich', 'Photo for review', 'Under review'],
      ['item-report', 'Whole Milk', 'Item report', 'Wrong brand', 'Closed'],
    ];
    for (const [id, ...texts] of expected) {
      for (const text of [...texts, sent]) {
        expect(row(id).getByText(text)).toBeTruthy();
      }
    }
  });

  it('says nothing was sent rather than showing an empty list', async () => {
    renderWithApollo(<MyReportsScreen />, {
      operationMocks: [
        recordMock(MyReviewSubmissionsDocument, { data: page([]) }).mock,
      ],
    });

    await drainTimers();
    expect(screen.getByText('Nothing sent for review yet')).toBeTruthy();
  });

  it('loads the next page when the list reaches its end', async () => {
    const [newer, ...older] = SUBMISSIONS;
    const mock = recordMock(MyReviewSubmissionsDocument, {
      dataFor: vars =>
        vars.after === 'cursor-1'
          ? page(older)
          : page(newer ? [newer] : [], 'cursor-1'),
    });
    renderWithApollo(<MyReportsScreen />, { operationMocks: [mock.mock] });
    await drainTimers();
    expect(
      screen.getByTestId(profileTestIDs.reportRow('recipe-report')),
    ).toBeTruthy();
    expect(
      screen.queryByTestId(profileTestIDs.reportRow('item-report')),
    ).toBeNull();

    act(() => {
      screen.UNSAFE_getByType(FlashList).props.onEndReached();
    });

    await drainTimers();
    expect(
      screen.getByTestId(profileTestIDs.reportRow('item-report')),
    ).toBeTruthy();
    expect(mock.fired).toContainEqual({ first: 20, after: 'cursor-1' });
  });
});

describe('MyReportsScreen over a recipe the device holds', () => {
  beforeEach(() => openReplicaForSeeds());
  afterEach(() => dropReplicaForSeeds());

  const [recipeReport] = SUBMISSIONS;
  const reportOf = (recipeId: string) =>
    recordMock(MyReviewSubmissionsDocument, {
      data: page([
        { ...recipeReport, recipe: { id: recipeId, name: 'Easy Fruit Pie' } },
      ]),
    }).mock;

  it('names a reported recipe by its held row', async () => {
    landRecipes([recipeRow({ id: 'r-1', name: 'Easy Fruit Pie, less sugar' })]);
    renderWithApollo(<MyReportsScreen />, {
      operationMocks: [reportOf('r-1')],
    });

    await drainTimers();
    expect(
      row('recipe-report').getByText('Easy Fruit Pie, less sugar'),
    ).toBeTruthy();
  });

  it('names no recipe whose delete is waiting to be sent', async () => {
    // Its scope is held and its row gone: the delete is the device's own.
    holdScopes(SyncScopeKind.Recipe, ['r-1']);
    renderWithApollo(<MyReportsScreen />, {
      operationMocks: [reportOf('r-1')],
    });

    await drainTimers();
    expect(row('recipe-report').queryByText('Easy Fruit Pie')).toBeNull();
    expect(row('recipe-report').getByText('Sam')).toBeTruthy();
  });
});
