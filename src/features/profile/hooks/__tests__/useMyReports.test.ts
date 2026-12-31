import { act } from '@testing-library/react-native';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import { MyReviewSubmissionsDocument } from '#features/profile/hooks/useMyReports.generated';
import { useMyReports } from '#features/profile/hooks/useMyReports';

/** Page one ends at `cursor-1`; asking past it returns the older report. */
const paging = () =>
  new EdgeServer().answersFrom(MyReviewSubmissionsDocument, variables => {
    const older = variables.after === 'cursor-1';
    const endCursor = older ? null : 'cursor-1';
    return {
      me: {
        id: 'user-1',
        reviewSubmissionsConnection: {
          edges: (older ? ['report-1'] : ['report-3', 'report-2']).map(id => ({
            node: { __typename: 'ItemEditSuggestionSubmission', id },
          })),
          pageInfo: { hasNextPage: endCursor !== null, endCursor },
        },
      },
    };
  });

const reportsOn = (server: EdgeServer) =>
  renderHookOnDevice(() => useMyReports(), { link: server.link }).result;

const ids = (result: { current: ReturnType<typeof useMyReports> }) =>
  result.current.reports.map(report => report.id);

describe('useMyReports', () => {
  it('reads a page at a time, appending the next after the last cursor', async () => {
    const server = paging();
    const result = reportsOn(server);

    expect(result.current.state).toBe('loading');
    await server.answered(MyReviewSubmissionsDocument);
    expect(ids(result)).toEqual(['report-3', 'report-2']);
    expect(result.current.state).toBe('ready');
    expect(result.current.hasMore).toBe(true);

    act(() => {
      result.current.loadMore();
    });

    await server.answered(MyReviewSubmissionsDocument, 2);
    expect(ids(result)).toEqual(['report-3', 'report-2', 'report-1']);
    expect(result.current.hasMore).toBe(false);
    expect(server.requestsFor(MyReviewSubmissionsDocument)).toEqual([
      { first: 20 },
      { first: 20, after: 'cursor-1' },
    ]);
  });

  it('keeps every page it read when asking again fails', async () => {
    const server = paging();
    const { result } = renderHookOnDevice(() => useMyReports(), {
      link: server.link,
      realLinks: true,
    });
    await server.answered(MyReviewSubmissionsDocument);
    act(() => {
      result.current.loadMore();
    });
    await server.answered(MyReviewSubmissionsDocument, 2);

    server.fails(
      MyReviewSubmissionsDocument,
      aRefusal(TopLevelErrorCode.InternalServerError),
    );
    act(() => {
      result.current.retry();
    });
    await server.answered(MyReviewSubmissionsDocument, 3);

    expect(ids(result)).toEqual(['report-3', 'report-2', 'report-1']);
    expect(result.current.state).toBe('ready');
  });

  it('reports an answered, empty list as empty rather than as a failure', async () => {
    const server = new EdgeServer().answers(MyReviewSubmissionsDocument, {
      me: {
        id: 'user-1',
        reviewSubmissionsConnection: {
          edges: [],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      },
    });
    const result = reportsOn(server);

    await server.answered(MyReviewSubmissionsDocument);
    expect(result.current.state).toBe('empty');
    expect(result.current.reports).toEqual([]);
    expect(result.current.hasMore).toBe(false);
  });

  it('reports a read that never got an answer as an error to retry', async () => {
    const server = new EdgeServer().fails(
      MyReviewSubmissionsDocument,
      new Error('boom'),
    );
    const result = reportsOn(server);

    await server.answered(MyReviewSubmissionsDocument);
    expect(result.current.state).toBe('error');

    act(() => {
      result.current.retry();
    });

    await server.answered(MyReviewSubmissionsDocument, 2);
    expect(server.requestsFor(MyReviewSubmissionsDocument)).toHaveLength(2);
  });
});
