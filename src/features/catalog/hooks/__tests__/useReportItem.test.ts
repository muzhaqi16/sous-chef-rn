import { act } from '@testing-library/react-native';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  EdgeServer,
  renderHookOnDevice,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import { CreateItemReportDocument } from '#operations/item/item.generated';
import { CreateOutcome, ErrorCode } from '#graphql/generated/schemaTypes';
import { useReportItem } from '#features/catalog/hooks/useReportItem';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { errorService } from '#services/errorService';

const REASON = 'The photo shows a completely different product.';

const answering = (outcome: CreateOutcome = CreateOutcome.Created) =>
  new EdgeServer().answers(CreateItemReportDocument, {
    createItemReport: {
      __typename: 'CreateItemReportPayload',
      outcome,
      item: { id: 'item-1' },
    },
  });

/** A server answering the report with `refusal`, a member of its union. */
const refusing = (
  refusal: AnswerOf<typeof CreateItemReportDocument>['createItemReport'],
) =>
  new EdgeServer().answers(CreateItemReportDocument, {
    createItemReport: refusal,
  });

/** Reports item-1 over `server`, as the person sends it; what it settled. */
async function report(server: EdgeServer, reason: string, imageId?: string) {
  const { result } = renderHookOnDevice(() => useReportItem(), {
    link: server.link,
  });
  let succeeded: boolean | undefined;
  await act(async () => {
    succeeded = await result.current.reportItem('item-1', reason, imageId);
  });
  return succeeded;
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useReportItem', () => {
  it('sends the trimmed reason and reports success', async () => {
    const server = answering();

    const succeeded = await report(server, `  ${REASON} `);

    expect(succeeded).toBe(true);
    expect(server.requestsFor(CreateItemReportDocument)).toEqual([
      { input: { itemId: 'item-1', reason: REASON } },
    ]);
    expect(toastService.success).toHaveBeenCalledWith(
      expect.stringContaining('admin'),
    );
  });

  it('names the photo the report is about', async () => {
    const server = answering();

    await report(server, REASON, 'photo-9');

    expect(server.requestsFor(CreateItemReportDocument)).toEqual([
      { input: { itemId: 'item-1', reason: REASON, imageId: 'photo-9' } },
    ]);
  });

  // The caller's own report is still open, so the server recorded nothing new.
  // A retry can't improve on it, so this counts as sent.
  it('says a repeat was already reported, and counts it as sent', async () => {
    const succeeded = await report(answering(CreateOutcome.Merged), REASON);

    expect(succeeded).toBe(true);
    expect(toastService.info).toHaveBeenCalledWith(
      expect.stringContaining('waiting'),
    );
    expect(toastService.success).not.toHaveBeenCalled();
  });

  // A server that predates `outcome` answers a repeat with a Conflict.
  it('treats an already-flagged item as sent rather than failed', async () => {
    const succeeded = await report(
      refusing({
        __typename: 'ConflictError',
        code: ErrorCode.Conflict,
        message: 'Item already flagged',
      }),
      REASON,
    );

    expect(succeeded).toBe(true);
    expect(toastService.info).toHaveBeenCalledWith(
      expect.stringContaining('waiting'),
    );
  });

  // The server's text is English by construction, so the reader sees the
  // caller's own copy in their language; the server's sentence stays in the log.
  it("routes a refusal to localized copy, never the server's text", async () => {
    const succeeded = await report(
      refusing({
        __typename: 'ValidationError',
        code: ErrorCode.ValidationFailed,
        message: 'Reason is too long',
        issues: [{ path: 'reason' }],
      }),
      REASON,
    );

    expect(succeeded).toBe(false);
    expect(alertService.alert).toHaveBeenCalledWith(
      "Couldn't send that",
      'Something went wrong sending your report. Please try again.',
    );
    expect(alertService.alert).not.toHaveBeenCalledWith(
      expect.any(String),
      'Reason is too long',
    );
  });

  it('distinguishes a missing item from a generic failure', async () => {
    const succeeded = await report(
      refusing({
        __typename: 'NotFoundError',
        code: ErrorCode.NotFound,
        message: 'No such item',
      }),
      REASON,
    );

    expect(succeeded).toBe(false);
    expect(alertService.alert).toHaveBeenCalledWith(
      'Item not found',
      expect.stringContaining('catalog'),
    );
  });

  // Per-operation limits arrive as a top-level GraphQL error, not a union
  // member, carrying the retryAfter the copy states.
  it('recognises the rate limit even though it is not a union member', async () => {
    const server = new EdgeServer().fails(
      CreateItemReportDocument,
      aRefusal('OPERATION_RATE_LIMITED', { retryAfter: 600 }),
    );

    const succeeded = await report(server, REASON);

    expect(succeeded).toBe(false);
    expect(alertService.alert).toHaveBeenCalledWith(
      "Couldn't send that",
      expect.stringContaining('10 minute'),
    );
  });

  it("shows an unexpected member's code copy, never its text", async () => {
    const succeeded = await report(
      refusing({
        __typename: 'ForbiddenError',
        code: ErrorCode.Forbidden,
        message: 'Not allowed',
      }),
      REASON,
    );

    expect(succeeded).toBe(false);
    expect(alertService.alert).toHaveBeenCalledWith(
      "Couldn't send that",
      errorService.getUserFriendlyMessage(
        ErrorCode.Forbidden,
        'Something went wrong sending your report. Please try again.',
      ),
    );
    expect(
      JSON.stringify(jest.mocked(alertService.alert).mock.calls),
    ).not.toContain('Not allowed');
  });
});
