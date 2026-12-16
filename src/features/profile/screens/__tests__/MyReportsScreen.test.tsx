import React from 'react';
import { FlashList } from '@shopify/flash-list';
import { act, screen, within } from '@testing-library/react-native';
import { aRecipe, aRemovedRecipe } from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { drainTimers } from '#/test-utils/drainTimers';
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

const SENT_AT = '2026-10-03T09:00:00.000Z';

const row = (id: string) =>
  within(screen.getByTestId(profileTestIDs.reportRow(id)));

/** The person's list of reports, over what `server` answers. */
async function openReports(server: EdgeServer, ...seed: Seed[]) {
  renderOnDevice(<MyReportsScreen />, { seed, link: server.link });
  await drainTimers();
  return server;
}

/** A server answering one report of the recipe `recipeId`, by Sam. */
const reportingRecipe = (recipeId: string) =>
  new EdgeServer().answers(MyReviewSubmissionsDocument, {
    me: {
      id: 'user-1',
      reviewSubmissionsConnection: {
        edges: [
          {
            node: {
              __typename: 'UserReportSubmission',
              id: 'recipe-report',
              sentAt: SENT_AT,
              status: 'PENDING',
              report: { type: 'SPAM', contentType: 'RECIPE' },
              reportedUser: { displayName: 'Sam' },
              recipe: { id: recipeId, name: 'Easy Fruit Pie' },
            },
          },
        ],
        pageInfo: { hasNextPage: false, endCursor: null },
      },
    },
  });

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('MyReportsScreen', () => {
  it('shows each thing sent for review: what, why, when, and where it stands', async () => {
    await openReports(
      new EdgeServer().answers(MyReviewSubmissionsDocument, {
        me: {
          id: 'user-1',
          reviewSubmissionsConnection: {
            edges: [
              {
                node: {
                  __typename: 'UserReportSubmission',
                  id: 'recipe-report',
                  sentAt: SENT_AT,
                  status: 'PENDING',
                  senderNote: null,
                  reviewNote: null,
                  report: { type: 'SPAM', contentType: 'RECIPE' },
                  reportedUser: { displayName: 'Sam' },
                  recipe: { id: 'r-1', name: 'Easy Fruit Pie' },
                },
              },
              {
                node: {
                  __typename: 'UserReportSubmission',
                  id: 'profile-report',
                  sentAt: SENT_AT,
                  status: 'ACCEPTED',
                  senderNote: null,
                  reviewNote: null,
                  report: { type: 'IMPERSONATION', contentType: 'PROFILE' },
                  reportedUser: { displayName: 'Sam' },
                  recipe: null,
                },
              },
              {
                node: {
                  __typename: 'ItemEditSuggestionSubmission',
                  id: 'edit',
                  sentAt: SENT_AT,
                  status: 'DECLINED',
                  senderNote: 'The net weight on the label is 16 oz',
                  reviewNote: 'The label we hold says 10 oz',
                  item: { name: 'Roasted Garlic Hummus' },
                },
              },
              {
                node: {
                  __typename: 'ItemPhotoSubmission',
                  id: 'photo',
                  sentAt: SENT_AT,
                  status: 'IN_REVIEW',
                  senderNote: null,
                  reviewNote: null,
                  item: { name: 'Deviled Egg Sandwich' },
                  photo: { url: 'https://cdn.test/photo.jpg', variants: [] },
                },
              },
              {
                node: {
                  __typename: 'ItemReportSubmission',
                  id: 'item-report',
                  sentAt: SENT_AT,
                  status: 'DECLINED',
                  senderNote: 'Wrong brand',
                  reviewNote: null,
                  item: { name: 'Whole Milk' },
                  photo: null,
                },
              },
            ],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      }),
    );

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
    await openReports(
      new EdgeServer().answers(MyReviewSubmissionsDocument, {
        me: {
          id: 'user-1',
          reviewSubmissionsConnection: {
            edges: [],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      }),
    );

    expect(screen.getByText('Nothing sent for review yet')).toBeTruthy();
  });

  it('loads the next page when the list reaches its end', async () => {
    const server = await openReports(
      new EdgeServer().answersFrom(MyReviewSubmissionsDocument, variables => ({
        me: {
          id: 'user-1',
          reviewSubmissionsConnection: {
            edges: [
              {
                node: {
                  __typename: 'ItemEditSuggestionSubmission',
                  id: variables.after === 'cursor-1' ? 'older' : 'newer',
                },
              },
            ],
            pageInfo:
              variables.after === 'cursor-1'
                ? { hasNextPage: false, endCursor: null }
                : { hasNextPage: true, endCursor: 'cursor-1' },
          },
        },
      })),
    );
    expect(screen.getByTestId(profileTestIDs.reportRow('newer'))).toBeTruthy();
    expect(screen.queryByTestId(profileTestIDs.reportRow('older'))).toBeNull();

    act(() => {
      screen.UNSAFE_getByType(FlashList).props.onEndReached();
    });

    await drainTimers();
    expect(screen.getByTestId(profileTestIDs.reportRow('older'))).toBeTruthy();
    expect(server.requestsFor(MyReviewSubmissionsDocument)).toContainEqual({
      first: 20,
      after: 'cursor-1',
    });
  });

  it('names a reported recipe by the row the device holds', async () => {
    await openReports(
      reportingRecipe('r-1'),
      aRecipe({ id: 'r-1', name: 'Easy Fruit Pie, less sugar' }),
    );

    expect(
      row('recipe-report').getByText('Easy Fruit Pie, less sugar'),
    ).toBeTruthy();
  });

  it('names no recipe whose delete is waiting to be sent', async () => {
    await openReports(reportingRecipe('r-1'), aRemovedRecipe('r-1'));

    expect(row('recipe-report').queryByText('Easy Fruit Pie')).toBeNull();
    expect(row('recipe-report').getByText('Sam')).toBeTruthy();
  });
});
