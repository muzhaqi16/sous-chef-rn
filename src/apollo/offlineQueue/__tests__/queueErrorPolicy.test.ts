import {
  CombinedGraphQLErrors,
  CombinedProtocolErrors,
  ServerError,
} from '@apollo/client/errors';
import {
  classifyError,
  classifyReplayResult,
  isClientFault,
  refusedBatchRowCode,
  ReplayRejectedError,
  transientBatchRowCode,
} from '../queueErrorPolicy';
import {
  ErrorCode,
  ErrorDisposition,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import { SessionError } from '#apollo/utils/sessionError';

describe('classifyReplayResult', () => {
  it('returns applied for a success payload', () => {
    expect(
      classifyReplayResult({
        __typename: 'CreateShoppingListPayload',
        shoppingList: { id: 'list-1' },
      }),
    ).toEqual({ status: 'applied' });
  });

  it('returns applied for a converged success payload (favorites / cooking logs / sync ops)', () => {
    // A re-favorite / re-cook / sync replay converges as a SUCCESS payload: its
    // typename doesn't end in `Error`, so it's already applied.
    expect(
      classifyReplayResult({
        __typename: 'AddRecipeToFavoritesPayload',
        savedRecipe: { __typename: 'SavedRecipe', id: 'saved-1' },
      }),
    ).toEqual({ status: 'applied' });
    expect(
      classifyReplayResult({
        __typename: 'DeletePantryItemPayload',
        converged: true,
        pantryItem: null,
      }),
    ).toEqual({ status: 'applied' });
  });

  it('returns applied for scalar, null, and absent payloads', () => {
    expect(classifyReplayResult(true)).toEqual({ status: 'applied' });
    expect(classifyReplayResult(null)).toEqual({ status: 'applied' });
    expect(classifyReplayResult(undefined)).toEqual({ status: 'applied' });
    expect(classifyReplayResult({})).toEqual({ status: 'applied' });
  });

  it('converges on AlreadyApplied, a resend whose write applied with nothing to answer', () => {
    expect(
      classifyReplayResult({
        __typename: 'AlreadyApplied',
        reason: 'RESULT_UNAVAILABLE',
        converged: true,
      }),
    ).toEqual({ status: 'converged' });
  });

  it('rejects a generic ConflictError (a real version/uniqueness conflict)', () => {
    // Same typename, different code — a genuine conflict must NOT be swallowed
    // as converged. Matched on the code, never the message.
    expect(
      classifyReplayResult({
        __typename: 'ConflictError',
        code: 'CONFLICT',
        message: 'version conflict',
      }),
    ).toEqual({ status: 'rejected', typename: 'ConflictError' });
    // No code at all → also rejected.
    expect(
      classifyReplayResult({
        __typename: 'ConflictError',
        message: 'version conflict',
      }),
    ).toEqual({ status: 'rejected', typename: 'ConflictError' });
  });

  it('rejects a create whose minted id names a row the caller does not own', () => {
    // The server answers a foreign client id as a plain CONFLICT. That is not
    // the already-applied replay: the write is withdrawn and reported, and the
    // id is not re-minted, since writes queued behind it already name it.
    expect(
      classifyReplayResult({
        __typename: 'ConflictError',
        code: 'CONFLICT',
        message: 'A row with this id already exists',
      }),
    ).toEqual({ status: 'rejected', typename: 'ConflictError' });
  });

  it('returns rejected for other error payloads', () => {
    for (const typename of [
      'ValidationError',
      'ForbiddenError',
      'NotFoundError',
    ]) {
      expect(
        classifyReplayResult({
          __typename: typename,
          message: 'refused',
        }),
      ).toEqual({ status: 'rejected', typename });
    }
  });
});

describe('classifyError — ReplayRejectedError', () => {
  it('classifies by payload typename, never by message heuristics', () => {
    // The message contains "expired", which the string heuristics would
    // classify as a retryable auth error — a rejected replay must stay
    // non-retryable regardless of the server's message text.
    const error = new ReplayRejectedError(
      'ValidationError',
      'the coupon has expired',
    );

    const queueError = classifyError(error);

    expect(queueError.type).toBe('unknown');
    expect(queueError.retryable).toBe(false);
    expect(queueError.code).toBe('ValidationError');
    expect(queueError.message).toBe('the coupon has expired');
  });

  it('defers a DEADLOCK conflict as a retryable server error', () => {
    // The API documents DEADLOCK as a transient lock conflict ("safe to
    // retry") — the entry must stay queued for the next drain instead of
    // being reverted + dequeued like a genuine refusal.
    const error = new ReplayRejectedError(
      'ConflictError',
      'Transient lock conflict, safe to retry',
      'DEADLOCK',
      null,
      'RETRY',
    );

    const queueError = classifyError(error);

    expect(queueError.type).toBe('server');
    expect(queueError.retryable).toBe(true);
    expect(queueError.code).toBe('DEADLOCK');
  });

  it('keeps a non-DEADLOCK ConflictError permanently rejected', () => {
    const error = new ReplayRejectedError(
      'ConflictError',
      'You already reviewed this recipe',
      'CONFLICT',
    );

    const queueError = classifyError(error);

    expect(queueError.type).toBe('unknown');
    expect(queueError.retryable).toBe(false);
    expect(queueError.code).toBe('ConflictError');
  });
});

describe('classifyError — a version conflict on either channel', () => {
  // A withdrawal shows the "overwritten" copy only for type `conflict`; each
  // spelling of the conflict has to reach it, or the user reads a generic refusal.
  it('classifies a refusal payload coded VERSION_CONFLICT as a conflict', () => {
    const queueError = classifyError(
      new ReplayRejectedError(
        'ConflictError',
        'stale version',
        ErrorCode.VersionConflict,
      ),
    );
    expect(queueError).toMatchObject({ type: 'conflict', retryable: true });
  });

  it('classifies a thrown VERSION_CONFLICT as a conflict', () => {
    const queueError = classifyError(
      new CombinedGraphQLErrors({
        errors: [
          {
            message: 'stale version',
            extensions: { code: TopLevelErrorCode.VersionConflict },
          },
        ],
      }),
    );
    expect(queueError).toMatchObject({
      type: 'conflict',
      code: TopLevelErrorCode.VersionConflict,
    });
  });
});

describe('classifyError — a retired unit reference', () => {
  // The API merged 46 alias `Unit` rows into their canonical row. A write
  // queued before that names an id the server cannot resolve; the write itself
  // is fine, so it is re-resolved and re-sent rather than reverted.
  it('classifies a NotFoundError naming a Unit as retryable', () => {
    const error = new ReplayRejectedError(
      'NotFoundError',
      'Unit not found',
      'NOT_FOUND',
      'Unit',
    );

    const queueError = classifyError(error);

    expect(queueError.type).toBe('stale-reference');
    expect(queueError.retryable).toBe(true);
  });

  it('matches the resource name case-insensitively', () => {
    // `resource` is documented as a logical type name, not an enum, so its
    // casing is not part of a contract worth pinning a behaviour to.
    const error = new ReplayRejectedError(
      'NotFoundError',
      'Unit not found',
      'NOT_FOUND',
      'unit',
    );

    expect(classifyError(error).type).toBe('stale-reference');
  });

  it('leaves a UNIT_INVALID refusal permanently rejected', () => {
    // The code says the unit is invalid FOR THE OPERATION — curation, no
    // conversion route, a fact the food does not record. A vocabulary refresh
    // clears none of those, and the replay re-sends the same unit, so retrying
    // only reaches the same withdrawal several drains later.
    const error = new ReplayRejectedError(
      'ValidationError',
      'That unit cannot be used here',
      'UNIT_INVALID',
    );

    const queueError = classifyError(error);

    expect(queueError.type).toBe('unknown');
    expect(queueError.retryable).toBe(false);
  });

  it('leaves a NotFoundError about anything else permanently rejected', () => {
    // Without the resource check this would retry a genuinely deleted row:
    // the item being gone and its unit being gone share a typename and a code.
    const error = new ReplayRejectedError(
      'NotFoundError',
      'Pantry item not found',
      'NOT_FOUND',
      'PantryItem',
    );

    const queueError = classifyError(error);

    expect(queueError.type).toBe('unknown');
    expect(queueError.retryable).toBe(false);
  });

  it('leaves a NotFoundError carrying no resource permanently rejected', () => {
    const error = new ReplayRejectedError(
      'NotFoundError',
      'Not found',
      'NOT_FOUND',
    );

    expect(classifyError(error).type).toBe('unknown');
  });
});

describe('classifyError — auth codes', () => {
  // The whole token-side family routes to `auth`, not just AUTH_TOKEN_EXPIRED:
  // QueueManager answers that classification with one proactiveTokenRefresh(),
  // which is exactly what a missing or expired token needs. Classifying them as
  // `unknown` instead would revert and dequeue the entry without ever retrying.
  it.each([
    'AUTH_TOKEN_EXPIRED',
    'AUTH_TOKEN_MISSING',
    'AUTH_REFRESH_TOKEN_INVALID',
    'UNAUTHENTICATED',
  ])('classifies %s as a retryable auth error', code => {
    const queueError = classifyError({ message: 'Not authorized', code });

    expect(queueError.type).toBe('auth');
    expect(queueError.retryable).toBe(true);
  });

  // A suspended account is permanent, so the resource-access branch must keep
  // winning over the auth branch — otherwise every queued entry spends a doomed
  // refresh attempt before failing anyway.
  it.each(['AUTH_ACCOUNT_SUSPENDED', 'FORBIDDEN'])(
    'keeps %s a permanent failure, ahead of the auth branch',
    code => {
      const queueError = classifyError({
        message: 'Account suspended or deleted',
        code,
      });

      expect(queueError.type).toBe('unknown');
      expect(queueError.retryable).toBe(false);
    },
  );

  // Current behavior, pinned deliberately: AUTH_ACCOUNT_LOCKED is excluded from
  // the session-ending set (the schema documents it as a temporary, self-clearing
  // failed-attempt lockout), so it reaches neither branch above and lands in the
  // permanent bucket — the queued change is reverted and dequeued over a window
  // that would have expired on its own. Revisit alongside the queue's deferral
  // policy; this test exists so the change is visible when it happens.
  it('currently treats AUTH_ACCOUNT_LOCKED as a permanent failure', () => {
    const queueError = classifyError({
      message: 'Too many attempts, try again later',
      code: 'AUTH_ACCOUNT_LOCKED',
    });

    expect(queueError.type).toBe('unknown');
    expect(queueError.retryable).toBe(false);
  });
});

// The queue replays through client.mutate, so a refusal arrives as one of
// Apollo's own error classes — not the flat `{ code }` object the suites above
// construct. Every code branch read `error.extensions.code`, which on
// CombinedGraphQLErrors is the RESPONSE-level extensions bag rather than the
// per-error one the API populates, so all of them were dead against real
// traffic while the synthetic fixtures kept passing.
// Each of these clears without the client doing anything. Withdrawing the write
// over one discards a change the server never refused.
describe('classifyError — load shedding and rate limits', () => {
  const combined = (code: string, disposition: string): CombinedGraphQLErrors =>
    new CombinedGraphQLErrors({
      errors: [{ message: 'Refused', extensions: { code, disposition } }],
    });

  // A build sends its own document, so an API deploy or an app update can cure
  // a write the schema does not validate; only the age horizon ends it.
  it('defers a write the schema does not validate, with no in-run retry', () => {
    const queueError = classifyError(
      combined('GRAPHQL_VALIDATION_FAILED', 'RESOLVE'),
    );

    expect(queueError.type).toBe('server');
    expect(queueError.retryable).toBe(false);
  });

  it('defers SERVICE_UNAVAILABLE and retries it in-run', () => {
    const queueError = classifyError(combined('SERVICE_UNAVAILABLE', 'RETRY'));

    expect(queueError.type).toBe('server');
    expect(queueError.retryable).toBe(true);
    expect(queueError.retryAfterMs).toBeUndefined();
  });

  // A re-send inside the window is refused again and spends the budget.
  it.each(['RATE_LIMIT_EXCEEDED', 'OPERATION_RATE_LIMITED'])(
    'defers %s without an in-run retry, holding for its retryAfter',
    code => {
      const queueError = classifyError(
        new CombinedGraphQLErrors({
          errors: [
            {
              message: 'Refused',
              extensions: { code, disposition: 'RETRY', retryAfter: 42 },
            },
          ],
        }),
      );

      expect(queueError.type).toBe('server');
      expect(queueError.retryable).toBe(false);
      expect(queueError.code).toBe(code);
      expect(queueError.retryAfterMs).toBe(42_000);
    },
  );

  it('holds for the per-operation window when no retryAfter is named', () => {
    const queueError = classifyError(combined('RATE_LIMIT_EXCEEDED', 'RETRY'));

    expect(queueError.retryAfterMs).toBe(60_000);
  });

  it('defers a 503 that carries no GraphQL code', () => {
    const queueError = classifyError(
      new ServerError('Service Unavailable', {
        response: { status: 503 } as Response,
        bodyText: 'Service Unavailable',
      }),
    );

    expect(queueError.type).toBe('server');
    expect(queueError.retryable).toBe(true);
  });
});

describe('classifyError — real Apollo error shapes', () => {
  const combined = (code: string, message = 'Refused'): CombinedGraphQLErrors =>
    new CombinedGraphQLErrors({
      errors: [{ message, extensions: { code } }],
    });

  // Pins the reason readErrorCode exists: the property the old code read is a
  // different bag from the one the API populates, and it is empty here. If this
  // ever starts carrying the per-error code, the helper can be simplified.
  it('does not expose the per-error code on the response-level extensions', () => {
    const error = combined('FORBIDDEN');

    expect(error.extensions?.code).toBeUndefined();
    expect(error.errors[0]!.extensions?.code).toBe('FORBIDDEN');
  });

  it('reads the code from a CombinedGraphQLErrors, not the response extensions', () => {
    const queueError = classifyError(combined('AUTH_TOKEN_EXPIRED'));

    expect(queueError.code).toBe('AUTH_TOKEN_EXPIRED');
    expect(queueError.type).toBe('auth');
    expect(queueError.retryable).toBe(true);
  });

  it('reads the code from a CombinedProtocolErrors', () => {
    const queueError = classifyError(
      new CombinedProtocolErrors([
        { message: 'Denied', extensions: { code: 'FORBIDDEN' } },
      ]),
    );

    expect(queueError.code).toBe('FORBIDDEN');
    expect(queueError.type).toBe('unknown');
  });

  it('skips leading errors that carry no code', () => {
    const queueError = classifyError(
      new CombinedGraphQLErrors({
        errors: [
          { message: 'No code here' },
          { message: 'Denied', extensions: { code: 'FORBIDDEN' } },
        ],
      }),
    );

    expect(queueError.code).toBe('FORBIDDEN');
  });

  // Apollo 4 throws ServerError with statusCode directly.
  it('defers a 5xx ServerError instead of failing it permanently', () => {
    const queueError = classifyError(
      new ServerError('Internal Server Error', {
        response: { status: 500 } as Response,
        bodyText: 'Internal Server Error',
      }),
    );

    expect(queueError.type).toBe('server');
    expect(queueError.retryable).toBe(true);
  });

  it('keeps a 4xx ServerError a permanent failure', () => {
    const queueError = classifyError(
      new ServerError('Bad Request', {
        response: { status: 400 } as Response,
        bodyText: 'Bad Request',
      }),
    );

    expect(queueError.type).toBe('unknown');
    expect(queueError.retryable).toBe(false);
  });

  // A refusal before execution answers a GraphQL envelope under a non-2xx
  // status as `application/json`, which Apollo leaves unparsed in `bodyText`.
  const refusedBeforeExecution = (
    status: number,
    extensions: Record<string, unknown>,
    headers: Record<string, string> = {},
  ) =>
    new ServerError(`Response not successful: Received status code ${status}`, {
      response: new Response(null, { status, headers }),
      bodyText: JSON.stringify({
        errors: [{ message: 'refused', extensions }],
      }),
    });

  it('defers a rate-limited write for the delay the body states', () => {
    const queueError = classifyError(
      refusedBeforeExecution(429, {
        code: 'RATE_LIMIT_EXCEEDED',
        disposition: 'RETRY',
        retryAfter: 30,
      }),
    );

    expect(queueError).toMatchObject({
      type: 'server',
      code: 'RATE_LIMIT_EXCEEDED',
      retryable: false,
      retryAfterMs: 30_000,
    });
  });

  it('reads the delay from the Retry-After header when the body states none', () => {
    const queueError = classifyError(
      refusedBeforeExecution(
        429,
        { code: 'RATE_LIMIT_EXCEEDED', disposition: 'RETRY' },
        { 'retry-after': '45' },
      ),
    );

    expect(queueError.retryAfterMs).toBe(45_000);
  });

  it.each([
    [
      'refused before execution',
      refusedBeforeExecution(
        503,
        { code: 'SERVICE_UNAVAILABLE', disposition: 'RETRY' },
        { 'retry-after': '5' },
      ),
    ],
    [
      'answered',
      new CombinedGraphQLErrors({
        errors: [
          {
            message: 'busy',
            extensions: {
              code: 'SERVICE_UNAVAILABLE',
              disposition: 'RETRY',
              retryAfter: 5,
            },
          },
        ],
      }),
    ],
  ])('holds a shed write (%s) for the wait it names', (_form, shed) => {
    expect(classifyError(shed)).toMatchObject({
      type: 'server',
      code: 'SERVICE_UNAVAILABLE',
      retryable: false,
      retryAfterMs: 5_000,
    });
  });

  it('defers a write the server timed out on', () => {
    const queueError = classifyError(
      refusedBeforeExecution(503, {
        code: 'SERVICE_UNAVAILABLE',
        disposition: 'RETRY',
      }),
    );

    expect(queueError).toMatchObject({
      type: 'server',
      code: 'SERVICE_UNAVAILABLE',
      retryable: true,
    });
  });

  it('fails a write refused as PAYLOAD_TOO_LARGE once, with its code', () => {
    const queueError = classifyError(
      refusedBeforeExecution(413, {
        code: 'PAYLOAD_TOO_LARGE',
        disposition: 'FAIL',
      }),
    );

    expect(queueError).toMatchObject({
      type: 'unknown',
      code: 'PAYLOAD_TOO_LARGE',
      retryable: false,
    });
  });

  // The session path's errors carry their code on the error itself.
  it('reads a code carried flat on the error', () => {
    expect(classifyError({ message: 'x', code: 'FORBIDDEN' }).code).toBe(
      'FORBIDDEN',
    );
    expect(
      classifyError({ message: 'x', extensions: { code: 'FORBIDDEN' } }).code,
    ).toBe('FORBIDDEN');
  });

  it('tolerates null and undefined', () => {
    expect(classifyError(null).type).toBe('unknown');
    expect(classifyError(undefined).type).toBe('unknown');
  });
});

// A refused build can't replay anything until the user updates from the store.
// Dropping the entry would lose work over a condition they can actually fix, so
// it stays queued — without burning the in-run retries on attempts that send
// the same version and are refused identically.
describe('classifyError — a disposition decides what the code does not', () => {
  const refused = (code: string, disposition: string) =>
    new CombinedGraphQLErrors({
      errors: [{ message: 'Refused', extensions: { code, disposition } }],
    });
  const NEWER_THAN_THIS_BUILD = 'A_CODE_FROM_A_LATER_API';

  it('defers a code it has never seen when the server says RETRY', () => {
    expect(
      classifyError(refused(NEWER_THAN_THIS_BUILD, 'RETRY')),
    ).toMatchObject({ type: 'server', retryable: true });
  });

  it('keeps a code it has never seen when the server says RESOLVE, and counts it', () => {
    expect(
      classifyError(refused(NEWER_THAN_THIS_BUILD, 'RESOLVE')),
    ).toMatchObject({
      type: 'server',
      retryable: false,
      entryScoped: true,
      fault: true,
    });
  });

  it('refuses a code it has never seen when the server says FAIL', () => {
    expect(classifyError(refused(NEWER_THAN_THIS_BUILD, 'FAIL'))).toMatchObject(
      { type: 'unknown', retryable: false },
    );
  });

  it('defers a union member the server says to retry, for that row alone', () => {
    expect(
      classifyError(
        new ReplayRejectedError(
          'ConflictError',
          'Refused',
          NEWER_THAN_THIS_BUILD,
          null,
          'RETRY',
        ),
      ),
    ).toMatchObject({ type: 'server', retryable: true, entryScoped: true });
  });

  it('takes FAIL over a 5xx status, which alone would retry', () => {
    const queueError = classifyError(
      new ServerError('Internal Server Error', {
        response: new Response(null, { status: 500 }),
        bodyText: JSON.stringify({
          errors: [
            {
              message: 'refused',
              extensions: {
                code: 'DB_CONSTRAINT_VIOLATION',
                disposition: 'FAIL',
              },
            },
          ],
        }),
      }),
    );

    expect(queueError).toMatchObject({ type: 'unknown', retryable: false });
  });

  it('waits for an update without counting, on a document this build sent', () => {
    expect(
      classifyError(refused('GRAPHQL_VALIDATION_FAILED', 'RESOLVE')),
    ).toMatchObject({ entryScoped: true, fault: false });
  });

  it('pauses every write on an upgrade, without counting', () => {
    expect(
      classifyError(refused('CLIENT_UPGRADE_REQUIRED', 'RESOLVE')),
    ).toMatchObject({ entryScoped: false, fault: false });
  });

  it('refuses a suspended account, which no sign-in here can clear', () => {
    expect(
      classifyError(refused(ErrorCode.AuthAccountSuspended, 'RESOLVE')).type,
    ).toBe('unknown');
  });

  it('defers a refresh that failed on no credential, which no server answered', () => {
    expect(
      classifyError(
        new SessionError(
          TopLevelErrorCode.ServiceUnavailable,
          'Token refresh deferred',
          ErrorDisposition.Retry,
        ),
      ),
    ).toMatchObject({ type: 'server', retryable: true });
  });

  it('waits as long as the server asks for a send still running, then resends it', () => {
    const inProgress = new CombinedGraphQLErrors({
      errors: [
        {
          message: 'In progress',
          extensions: {
            code: TopLevelErrorCode.OperationInProgress,
            disposition: 'RETRY',
            retryAfter: 2,
          },
        },
      ],
    });
    expect(classifyError(inProgress)).toMatchObject({
      type: 'server',
      retryable: true,
      entryScoped: true,
      retryAfterMs: 2000,
    });
  });

  it("refuses a key spent on other input and reports it as the app's fault", () => {
    const reused = refused(TopLevelErrorCode.OperationIdReused, 'FAIL');
    expect(classifyError(reused)).toMatchObject({
      type: 'unknown',
      retryable: false,
    });
    expect(isClientFault(reused)).toBe(true);
    expect(isClientFault(refused(ErrorCode.Conflict, 'FAIL'))).toBe(false);
  });

  it("reports a minted id another row holds as the app's fault", () => {
    expect(
      isClientFault(
        new ReplayRejectedError(
          'ConflictError',
          'taken',
          ErrorCode.AlreadyExists,
          null,
          'FAIL',
        ),
      ),
    ).toBe(true);
  });
});

describe('a batch answer, row by row', () => {
  const answer = (...dispositions: string[]) => ({
    results: [
      { didSucceed: true, failure: null },
      ...dispositions.map((disposition, index) => ({
        didSucceed: false,
        failure: { code: `ROW_${index}`, disposition },
      })),
    ],
  });

  it('finds nothing to settle when every row landed', () => {
    expect(transientBatchRowCode(answer())).toBeNull();
    expect(refusedBatchRowCode(answer())).toBeNull();
  });

  it('tells a row to retry from one refused', () => {
    expect(transientBatchRowCode(answer('FAIL', 'RETRY'))).toBe('ROW_1');
    expect(refusedBatchRowCode(answer('RETRY', 'RESOLVE'))).toBe('ROW_1');
  });

  it('refuses a row that states nothing this build knows', () => {
    expect(refusedBatchRowCode(answer('A_LATER_DISPOSITION'))).toBe('ROW_0');
  });
});

describe('classifyError — CLIENT_UPGRADE_REQUIRED', () => {
  it('defers the entry instead of reverting and dequeuing it', () => {
    const queueError = classifyError(
      new CombinedGraphQLErrors({
        errors: [
          {
            message: 'This app version is no longer supported.',
            extensions: {
              code: 'CLIENT_UPGRADE_REQUIRED',
              disposition: 'RESOLVE',
              minimumVersion: '5.0.0',
            },
          },
        ],
      }),
    );

    // QueueManager defers `network`/`server` regardless of `retryable`, so this
    // pair means "keep it PENDING, but don't spend attempts on it".
    expect(queueError.type).toBe('server');
    expect(queueError.retryable).toBe(false);
    expect(queueError.code).toBe('CLIENT_UPGRADE_REQUIRED');
  });
});
