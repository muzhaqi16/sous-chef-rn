import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Report } from '#features/profile/domain/report';
import { translateIn } from '#i18n';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { CreateUserReportDocument } from '../useReportContent.generated';
import { useReportContent, type ReportOutcome } from '../useReportContent';

const t = translateIn('profile');

const REPORT: Report = {
  reportedUserId: 'user-2',
  type: 'SPAM',
  contentType: 'RECIPE_REVIEW',
  contentId: 'review-1',
};

describe('useReportContent', () => {
  it('says a report needs a connection when the request never got an answer', async () => {
    const server = new EdgeServer().fails(
      CreateUserReportDocument,
      new NetworkRequestError('Network request failed'),
    );
    const { result } = renderHookOnDevice(() => useReportContent(), {
      link: server.link,
    });

    let outcome: ReportOutcome | undefined;
    await act(async () => {
      outcome = await result.current.reportContent(REPORT);
    });

    expect(outcome).toEqual({
      status: 'failed',
      body: t('reports.needsConnection'),
    });
    expect(server.requestsFor(CreateUserReportDocument)).toEqual([
      { input: REPORT },
    ]);
  });
});
