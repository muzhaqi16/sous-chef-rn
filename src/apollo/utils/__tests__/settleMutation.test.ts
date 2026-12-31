import { CombinedGraphQLErrors, ServerError } from '@apollo/client/errors';
import { alertService } from '#services/alertService';
import type { AlertButton } from '#platform/presenters';
import { toastService } from '#services/toastService';
import { errorService } from '#services/errorService';
import { storeApi } from '#store';
import { t } from '#i18n';
import type { ErrorDisposition } from '#graphql/generated/schemaTypes';
import {
  ErrorCode,
  TopLevelErrorCode,
  UnitDenial,
} from '#graphql/generated/schemaTypes';
import { getVersionConflictMessage } from '#apollo/utils/versionConflict';
import {
  CreatePantryItemDocument,
  CreatePantryItemUsageDocument,
  DeletePantryItemDocument,
  type CreatePantryItemMutation,
  type CreatePantryItemUsageMutation,
  type DeletePantryItemMutation,
} from '#features/pantry/graphql/pantry.generated';
import { operationNameOf } from '../documentOperation';
import { presentFailure } from '#utils/errors/presentFailure';
import { settleMutation, settledStatus } from '../settleMutation';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { OfflineRejectedError } from '#apollo/offlineQueue/OfflineRejectedError';
import { NeedsAccountError } from '#utils/errors/needsAccountError';
import { Telemetry } from '#services/telemetry';

// A payload member, its typename checked against the operation's result union.
type Member<T extends { __typename: string }> = {
  __typename: T['__typename'];
  code?: string;
  disposition?: ErrorDisposition;
  issues?: { path: string }[];
  resource?: string | null;
  validUnits?: string[];
  denial?: UnitDenial | null;
  available?: Extract<
    Use,
    { __typename: 'InsufficientQuantityError' }
  >['available'];
};
type Create = CreatePantryItemMutation['createPantryItem'];
type Use = CreatePantryItemUsageMutation['createPantryItemUsage'];
type Delete = DeletePantryItemMutation['deletePantryItem'];

const create = (member: Member<Create> | null) => () =>
  Promise.resolve({ data: { createPantryItem: member } });
const use = (member: Member<Use>) => () =>
  Promise.resolve({ data: { createPantryItemUsage: member } });
const remove = (member: Member<Delete>) => () =>
  Promise.resolve({ data: { deletePantryItem: member } });
const throwing = (error: unknown) => () => Promise.reject(error);

const FALLBACK = 'Could not save the item.';
const SERVER_TEXT = 'raw server English';
const options = { document: CreatePantryItemDocument, fallback: FALLBACK };
const alerts = () => (alertService.alert as jest.Mock).mock.calls;
const graphQLError = (code: string) =>
  new CombinedGraphQLErrors({
    errors: [{ message: SERVER_TEXT, extensions: { code } }],
  });

let reportError: jest.SpyInstance;
beforeEach(() => {
  jest.clearAllMocks();
  reportError = jest
    .spyOn(errorService, 'reportError')
    .mockImplementation(() => undefined);
});
afterEach(() => reportError.mockRestore());

describe('settleMutation', () => {
  it('settles an applied write as applied, with nothing to say', async () => {
    const onFailed = jest.fn();
    const settled = await settleMutation(
      create({ __typename: 'CreatePantryItemPayload' }),
      { ...options, onFailed },
    );

    expect(settled.status).toBe('applied');
    expect(onFailed).not.toHaveBeenCalled();
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('settles a queued write as queued, leaving the local change standing', async () => {
    const onFailed = jest.fn();
    const settled = await settleMutation(create(null), {
      ...options,
      onFailed,
    });

    expect(settled.status).toBe('queued');
    expect(onFailed).not.toHaveBeenCalled();
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('counts a resend the server already committed as applied', async () => {
    const settled = await settleMutation(
      create({ __typename: 'AlreadyApplied' }),
      options,
    );
    expect(settled.status).toBe('applied');
  });

  describe('an applied batch', () => {
    const batch =
      (...results: object[]) =>
      () =>
        Promise.resolve({
          data: {
            addItemsToShoppingList: {
              __typename: 'AddItemsToShoppingListPayload',
              results,
            },
          },
        });

    it('tells each element it refused, in the app’s terms, and stays applied', async () => {
      const settled = await settleMutation(
        batch(
          { index: 0, didSucceed: true, failure: null },
          {
            index: 1,
            didSucceed: false,
            failure: {
              code: 'NOT_FOUND',
              disposition: 'FAIL',
              message: SERVER_TEXT,
            },
          },
          {
            index: 2,
            didSucceed: false,
            failure: {
              code: 'VALIDATION_FAILED',
              issues: [{ path: 'items[2].stockAmount.packages.size' }],
            },
          },
        ),
        options,
      );

      expect(settled.status).toBe('applied');
      expect(settled.failure).toBeUndefined();
      expect(settled.refusedElement).toMatchObject({ code: 'NOT_FOUND' });
      expect(settled.refusedElement?.body).not.toContain(SERVER_TEXT);
      expect([...(settled.refusedElements ?? [])]).toEqual([
        [1, settled.refusedElement],
        // The field within its element, wherever that stood in the request.
        [
          2,
          expect.objectContaining({
            fieldPath: 'stockAmountPackagesSize',
            body: t('errors.field.stockAmountPackagesSize'),
          }),
        ],
      ]);
      expect(alertService.alert).not.toHaveBeenCalled();
    });

    it('takes an element a removal did not find as gone', async () => {
      const settled = await settleMutation(
        batch(
          { didSucceed: false, failure: { code: 'NOT_FOUND' } },
          { didSucceed: false, failure: { code: 'FORBIDDEN' } },
        ),
        { ...options, removal: true },
      );

      expect(settled.refusedElement).toMatchObject({ code: 'FORBIDDEN' });
      expect([...(settled.refusedElements?.keys() ?? [])]).toEqual([1]);
    });

    it('says nothing when every element landed', async () => {
      const settled = await settleMutation(
        batch({ index: 0, didSucceed: true, failure: null }),
        options,
      );

      expect(settled.refusedElement).toBeUndefined();
    });
  });

  it("states what the server refused in the app's terms, on either channel", async () => {
    const member = await settleMutation(
      create({ __typename: 'ConflictError', code: ErrorCode.VersionConflict }),
      { ...options, present: 'none' },
    );
    const thrown = await settleMutation(
      throwing(graphQLError(TopLevelErrorCode.NotFound)),
      { ...options, present: 'none' },
    );
    const unanswered = await settleMutation(
      throwing(new TypeError('Network request failed')),
      { ...options, present: 'none' },
    );

    expect(member.failure?.refusal).toMatchObject({
      kind: 'versionConflict',
      standing: true,
    });
    expect(thrown.failure?.refusal?.kind).toBe('notFound');
    expect(unanswered.failure?.refusal).toBeUndefined();
  });

  it('counts removing a row that is already gone as applied', async () => {
    const settled = await settleMutation(
      remove({ __typename: 'NotFoundError', code: ErrorCode.NotFound }),
      { document: DeletePantryItemDocument, fallback: FALLBACK, removal: true },
    );

    expect(settled.status).toBe('applied');
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('counts removing a row a thrown not-found says is already gone as applied', async () => {
    const settled = await settleMutation(
      throwing(graphQLError(TopLevelErrorCode.NotFound)),
      { document: DeletePantryItemDocument, fallback: FALLBACK, removal: true },
    );

    expect(settled.status).toBe('applied');
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(reportError).not.toHaveBeenCalled();
  });

  it('counts a refusal returned as data once, by operation and code, without reporting it as an error', async () => {
    await settleMutation(
      create({
        __typename: 'ValidationError',
        code: ErrorCode.ValidationFailed,
      }),
      options,
    );

    expect(Telemetry.increment).toHaveBeenCalledTimes(1);
    expect(Telemetry.increment).toHaveBeenCalledWith(
      'mutation_refused_total',
      1,
      {
        operation: operationNameOf(CreatePantryItemDocument),
        code: ErrorCode.ValidationFailed,
      },
    );
    expect(reportError).not.toHaveBeenCalled();
  });

  it('reports a missing record as not found when the write is not a removal', async () => {
    const settled = await settleMutation(
      create({ __typename: 'NotFoundError', code: ErrorCode.NotFound }),
      options,
    );

    expect(settled.status).toBe('failed');
    expect(alerts()).toEqual([[t('errors.notFoundTitle'), expect.any(String)]]);
  });

  describe('a refusal', () => {
    it("undoes the local change and shows the field's copy, never the server's", async () => {
      const onFailed = jest.fn();
      const settled = await settleMutation(
        create({
          __typename: 'ValidationError',
          code: ErrorCode.ValidationFailed,
          issues: [{ path: 'input.quantity' }],
        }),
        { ...options, onFailed },
      );

      expect(settled.status).toBe('failed');
      expect(onFailed).toHaveBeenCalledTimes(1);
      expect(alerts()).toEqual([
        [
          t('labels.error'),
          t('errors.field.quantity', { defaultValue: FALLBACK }),
        ],
      ]);
    });

    it('shows the same copy as an error toast when asked to, and no alert', async () => {
      await settleMutation(
        create({
          __typename: 'ValidationError',
          code: ErrorCode.ValidationFailed,
          issues: [{ path: 'input.quantity' }],
        }),
        { ...options, present: 'toast' },
      );

      expect(alerts()).toEqual([]);
      expect(toastService.error).toHaveBeenCalledWith(
        t('errors.field.quantity', { defaultValue: FALLBACK }),
      );
    });

    // A nested input's field (`amount.packages.size`) has copy of its own that
    // its last segment alone could never name.
    it("shows a nested field's own copy, by its whole path", async () => {
      const settled = await settleMutation(
        create({
          __typename: 'ValidationError',
          code: ErrorCode.ValidationFailed,
          issues: [{ path: 'stockAmount.packages.size' }],
        }),
        { ...options, present: 'none' },
      );

      expect(settled.failure).toMatchObject({
        field: 'size',
        body: t('errors.field.stockAmountPackagesSize'),
      });
    });

    it("shows the code's own copy when it says more than the field does", async () => {
      // Over-consuming reports INSUFFICIENT_QUANTITY on the quantity field. The
      // number the user typed is a valid one, so the field's "that quantity
      // isn't valid" is the wrong sentence; the pantry simply holds less.
      const settled = await settleMutation(
        create({
          __typename: 'ValidationError',
          code: ErrorCode.InsufficientQuantity,
          issues: [{ path: 'input.quantity' }],
        }),
        options,
      );

      expect(settled.status).toBe('failed');
      expect(alerts()).toEqual([
        [t('labels.error'), t('errors.codes.insufficientQuantity')],
      ]);
    });

    it("falls back to the caller's copy when nothing more specific applies", async () => {
      await settleMutation(create({ __typename: 'ForbiddenError' }), options);
      expect(alerts()).toEqual([[t('labels.error'), FALLBACK]]);
    });

    it("runs the caller's handler for its code alongside the message", async () => {
      const onUnitInvalid = jest.fn();
      await settleMutation(
        create({
          __typename: 'ValidationError',
          code: TopLevelErrorCode.UnitInvalid,
        }),
        { ...options, on: { [TopLevelErrorCode.UnitInvalid]: onUnitInvalid } },
      );

      expect(onUnitInvalid).toHaveBeenCalledTimes(1);
      expect(alerts()).toEqual([
        [t('errors.invalidUnitTitle'), t('errors.codes.unitInvalid')],
      ]);
    });
  });

  describe('a stock refusal', () => {
    it('says why the unit was refused and which units would work', async () => {
      await settleMutation(
        create({
          __typename: 'UnitEligibilityError',
          code: TopLevelErrorCode.UnitInvalid,
          issues: [{ path: 'usageAmount.measured.unit.unitId' }],
          validUnits: ['g', 'oz'],
          denial: UnitDenial.NoRoute,
        }),
        options,
      );

      expect(alerts()).toEqual([
        [
          t('errors.invalidUnitTitle'),
          t('errors.unitRefusedTryUnits', {
            reason: t('errors.unitDenied.noRoute'),
            units: 'g, oz',
          }),
        ],
      ]);
    });

    it('says what is left, in the unit asked', async () => {
      await settleMutation(
        use({
          __typename: 'InsufficientQuantityError',
          code: ErrorCode.InsufficientQuantity,
          issues: [{ path: 'usageAmount' }],
          available: {
            __typename: 'Quantity',
            value: 1.5,
            unit: { __typename: 'Unit', id: 'unit-cup', symbol: 'cup' },
          },
        }),
        {
          document: CreatePantryItemUsageDocument,
          fallback: FALLBACK,
          copy: {
            INSUFFICIENT_QUANTITY: { title: 'Not that much left', body: '' },
          },
        },
      );

      expect(alerts()).toEqual([
        [
          'Not that much left',
          t('errors.onlyAvailable', { amount: '1 1/2', unit: 'cups' }),
        ],
      ]);
    });
  });

  describe('a version conflict', () => {
    it('shows one conflict alert, the same whether it arrives as data or thrown', async () => {
      const withRefresh = { ...options, onConflictRefresh: jest.fn() };
      await settleMutation(
        create({
          __typename: 'ConflictError',
          code: ErrorCode.VersionConflict,
        }),
        withRefresh,
      );
      await settleMutation(
        throwing(graphQLError(ErrorCode.VersionConflict)),
        withRefresh,
      );

      const [asData, thrown] = alerts();
      expect(alerts()).toHaveLength(2);
      expect(asData?.slice(0, 2)).toEqual(thrown?.slice(0, 2));
      expect(asData?.[1]).toBe(getVersionConflictMessage());
    });

    it('shows the newer version on either conflict code, and says it is shown', async () => {
      const onVersionConflict = jest.fn();
      await settleMutation(
        create({
          __typename: 'ConflictError',
          code: ErrorCode.VersionConflict,
        }),
        { ...options, onVersionConflict },
      );
      await settleMutation(
        throwing(graphQLError(TopLevelErrorCode.VersionConflict)),
        { ...options, onVersionConflict },
      );

      expect(onVersionConflict).toHaveBeenCalledTimes(2);
      const shown = [
        t('errors.changedElsewhereTitle'),
        t('errors.changedElsewhereLatestShown'),
      ];
      expect(alerts()).toEqual([shown, shown]);
    });

    it('offers no Refresh button when the caller has nothing to refresh', async () => {
      await settleMutation(
        create({
          __typename: 'ConflictError',
          code: ErrorCode.VersionConflict,
        }),
        options,
      );
      expect(alerts()).toEqual([
        [t('errors.changedElsewhereTitle'), getVersionConflictMessage()],
      ]);
    });

    it("offers the caller's refresh, under the same heading whatever changed", async () => {
      const onConflictRefresh = jest.fn();
      await settleMutation(
        create({
          __typename: 'ConflictError',
          code: ErrorCode.VersionConflict,
        }),
        { ...options, onConflictRefresh },
      );

      expect(alerts()[0]?.slice(0, 2)).toEqual([
        t('errors.changedElsewhereTitle'),
        getVersionConflictMessage(),
      ]);
      const buttons = alerts()[0]?.[2] as AlertButton[];
      buttons.find(button => button.style !== 'cancel')?.onPress?.();
      expect(onConflictRefresh).toHaveBeenCalledTimes(1);
    });
  });

  describe('the error a failure arrived as', () => {
    it('is handed back, thrown or resolved', async () => {
      const refused = graphQLError(TopLevelErrorCode.InternalServerError);

      const thrown = await settleMutation(throwing(refused), options);
      const resolved = await settleMutation(
        () => Promise.resolve({ error: refused }),
        options,
      );

      expect(thrown.error).toBe(refused);
      expect(resolved.error).toBe(refused);
    });

    it('is absent for a refusal the payload returned', async () => {
      const settled = await settleMutation(
        create({ __typename: 'ConflictError', code: ErrorCode.Conflict }),
        options,
      );

      expect(settled.status).toBe('failed');
      expect(settled).not.toHaveProperty('error');
    });
  });

  describe('presentFailure', () => {
    it.each(['alert', 'toast'] as const)(
      'offers an account for what needs one, where a failure would be a %s',
      async present => {
        await settleMutation(throwing(new NeedsAccountError('Update')), {
          ...options,
          present,
        });

        expect(alerts()).toEqual([
          [
            t('withoutAccount.neededTitle'),
            t('withoutAccount.neededBody'),
            [
              expect.objectContaining({ text: t('labels.notNow') }),
              expect.objectContaining({ text: t('withoutAccount.create') }),
            ],
          ],
        ]);
      },
    );

    // A caller that settles with `present: 'none'` shows the failure later
    // exactly as settling would have.
    it('shows a failure handed back unshown as settling shows it', async () => {
      const onConflictRefresh = jest.fn();
      const conflict = create({
        __typename: 'ConflictError',
        code: ErrorCode.VersionConflict,
      });
      const settled = await settleMutation(conflict, {
        ...options,
        present: 'none',
      });
      expect(alerts()).toEqual([]);

      presentFailure(settled.failure!, { onConflictRefresh });
      await settleMutation(conflict, { ...options, onConflictRefresh });

      const [presented, settledAlert] = alerts();
      expect(presented).toEqual(settledAlert);
      const buttons = presented?.[2] as AlertButton[];
      buttons.find(button => button.style !== 'cancel')?.onPress?.();
      expect(onConflictRefresh).toHaveBeenCalledTimes(1);
    });
  });

  describe('a state conflict', () => {
    // `CONFLICT` refuses on state (already completed, already a member); only
    // the version codes mean the row changed since it was read.
    it('is described by its code, with no refresh offered', async () => {
      const onConflictRefresh = jest.fn();
      const settled = await settleMutation(
        create({ __typename: 'ConflictError', code: ErrorCode.Conflict }),
        { ...options, onConflictRefresh },
      );

      expect(settled.status).toBe('failed');
      expect(alerts()).toEqual([
        [
          t('labels.error'),
          errorService.getUserFriendlyMessage(ErrorCode.Conflict, FALLBACK),
        ],
      ]);
    });
  });

  describe('a failure the server gave no verdict on', () => {
    it("undoes the change and shows the caller's copy", async () => {
      const onFailed = jest.fn();
      const settled = await settleMutation(
        throwing(new NetworkRequestError('Network request failed')),
        { ...options, onFailed },
      );

      expect(settled.status).toBe('failed');
      expect(onFailed).toHaveBeenCalledTimes(1);
      expect(alerts()).toEqual([[t('labels.error'), FALLBACK]]);
    });

    it('treats a resolved error as it treats a thrown one', async () => {
      await settleMutation(
        () =>
          Promise.resolve({
            data: undefined,
            error: new Error('Network request failed'),
          }),
        options,
      );
      expect(alerts()).toEqual([[t('labels.error'), FALLBACK]]);
    });
  });

  it("puts a value refused before any resolver ran on its field's copy", async () => {
    const refused = new CombinedGraphQLErrors({
      errors: [
        {
          message: SERVER_TEXT,
          extensions: { code: 'BAD_USER_INPUT', field: 'input.media.imageUrl' },
        },
      ],
    });
    const settled = await settleMutation(
      () => Promise.resolve({ error: refused }),
      {
        ...options,
        present: 'none',
      },
    );

    expect(settled.failure).toMatchObject({
      field: 'imageUrl',
      body: t('errors.field.imageUrl'),
    });
  });

  it.each(['input.emails.1', 'input.emails[1]'])(
    'names the list, not the index, for a refused list entry (%s)',
    async field => {
      const refused = new CombinedGraphQLErrors({
        errors: [
          {
            message: SERVER_TEXT,
            extensions: { code: 'BAD_USER_INPUT', field },
          },
        ],
      });
      const settled = await settleMutation(throwing(refused), {
        ...options,
        present: 'none',
      });

      expect(settled.failure?.field).toBe('emails');
    },
  );

  it("shows a thrown refusal's code copy, not its text", async () => {
    await settleMutation(throwing(graphQLError(ErrorCode.Forbidden)), options);

    const [[, message]] = alerts();
    expect(message).toBe(
      errorService.getUserFriendlyMessage(ErrorCode.Forbidden, FALLBACK),
    );
    expect(message).not.toContain(SERVER_TEXT);
  });

  // One settings session against a down API reported 228 failures, all the
  // same known condition.
  describe('the report of a failure during a known outage', () => {
    const setApiUnavailable = (unavailable: boolean) => {
      storeApi.setState({
        isOnline: !unavailable,
        // `null` is what losing the link leaves: the API's state is unknown.
        // `true` means a probe PROVED it reachable, which is no outage at all.
        apiReachable: unavailable ? null : true,
      } as Partial<ReturnType<typeof storeApi.getState>>);
    };
    afterEach(() => setApiUnavailable(false));

    it.each([
      [
        'skips a network error while the API is unavailable',
        true,
        new NetworkRequestError('Network request failed'),
        0,
      ],
      [
        'skips an offline rejection while the API is unavailable',
        true,
        new OfflineRejectedError('Update'),
        0,
      ],
      [
        'still reports a non-network error while the API is unavailable',
        true,
        new Error('Validation failed: name required'),
        1,
      ],
      [
        'reports a network error while the API is reachable',
        false,
        new NetworkRequestError('Network request failed'),
        1,
      ],
    ])('%s', async (_, unavailable, error, reports) => {
      setApiUnavailable(unavailable);

      await settleMutation(throwing(error), { ...options, present: 'none' });

      expect(reportError).toHaveBeenCalledTimes(reports);
    });
  });

  // A failure is recorded once, from where it settles: classifying it to pick
  // its copy records nothing.
  describe('what one failure records', () => {
    const setApiUnavailable = (unavailable: boolean) => {
      storeApi.setState({
        isOnline: !unavailable,
        apiReachable: unavailable ? null : true,
      } as Partial<ReturnType<typeof storeApi.getState>>);
    };
    beforeEach(() => reportError.mockRestore());
    afterEach(() => setApiUnavailable(false));

    it.each([
      [
        'an outcome the person can fix, as a warning',
        graphQLError('PANTRY_ITEM_ALREADY_EXISTS'),
        { warnings: 1, errors: 0 },
      ],
      [
        'a fault, as one error',
        graphQLError('INTERNAL_SERVER_ERROR'),
        { warnings: 0, errors: 1 },
      ],
    ])('%s', async (_, error, { warnings, errors }) => {
      setApiUnavailable(false);

      await settleMutation(throwing(error), { ...options, present: 'none' });

      expect(Telemetry.warn).toHaveBeenCalledTimes(warnings);
      expect(Telemetry.trackError).toHaveBeenCalledTimes(errors);
    });

    it('nothing for what the phone held back for want of an account', async () => {
      await settleMutation(throwing(new NeedsAccountError('Update')), {
        ...options,
        present: 'none',
      });

      expect(Telemetry.warn).not.toHaveBeenCalled();
      expect(Telemetry.trackError).not.toHaveBeenCalled();
    });

    it('nothing for a send refused offline while the API is unavailable', async () => {
      setApiUnavailable(true);

      await settleMutation(throwing(new OfflineRejectedError('Update')), {
        ...options,
        present: 'none',
      });

      expect(Telemetry.warn).not.toHaveBeenCalled();
      expect(Telemetry.trackError).not.toHaveBeenCalled();
    });
  });

  describe('a committed write whose response also carries an error', () => {
    // Apollo 4.2 resolves `{ data, error }` together when a mutation commits
    // and a field in its selection errors. The payload is the server's verdict.
    const committedWithFieldError = () =>
      Promise.resolve({
        data: { createPantryItem: { __typename: 'CreatePantryItemPayload' } },
        error: graphQLError(TopLevelErrorCode.InternalServerError),
      });

    it('is applied, not reverted', async () => {
      const onFailed = jest.fn();
      const settled = await settleMutation(committedWithFieldError, {
        ...options,
        onFailed,
      });

      expect(settled.status).toBe('applied');
      expect(onFailed).not.toHaveBeenCalled();
      expect(alerts()).toEqual([]);
    });

    it('still fails when the error comes with no usable payload', async () => {
      const settled = await settleMutation(
        () =>
          Promise.resolve({
            data: { createPantryItem: null },
            error: graphQLError(TopLevelErrorCode.InternalServerError),
          }),
        options,
      );

      expect(settled.status).toBe('failed');
    });
  });

  describe('a removal that never reached the service', () => {
    // A bare HTTP 404 — a misrouted endpoint or a proxy — carries no GraphQL
    // verdict, so it cannot mean "the row is already gone".
    const httpNotFound = () =>
      new ServerError('Response not successful', {
        response: new Response('', { status: 404 }),
        bodyText: '',
      });

    it('is not reported as removed', async () => {
      const onFailed = jest.fn();
      const settled = await settleMutation(throwing(httpNotFound()), {
        document: DeletePantryItemDocument,
        fallback: FALLBACK,
        removal: true,
        onFailed,
      });

      expect(settled.status).toBe('failed');
      expect(onFailed).toHaveBeenCalledTimes(1);
    });

    it('still converges when the service itself says it is gone', async () => {
      const settled = await settleMutation(
        remove({ __typename: 'NotFoundError', code: ErrorCode.NotFound }),
        {
          document: DeletePantryItemDocument,
          fallback: FALLBACK,
          removal: true,
        },
      );

      expect(settled.status).toBe('applied');
    });
  });

  describe('settledStatus', () => {
    it('classifies without reporting anything', async () => {
      const read = async (run: () => Promise<{ data?: unknown }>) =>
        settledStatus(await run());

      expect(
        await read(create({ __typename: 'CreatePantryItemPayload' })),
      ).toBe('applied');
      expect(await read(create(null))).toBe('queued');
      expect(await read(create({ __typename: 'ForbiddenError' }))).toBe(
        'failed',
      );
      expect(
        settledStatus(
          await remove({
            __typename: 'NotFoundError',
            code: ErrorCode.NotFound,
          })(),
          { removal: true },
        ),
      ).toBe('applied');
      expect(settledStatus(undefined)).toBe('failed');
      expect(alertService.alert).not.toHaveBeenCalled();
      expect(reportError).not.toHaveBeenCalled();
    });
  });

  describe('presenting a failure', () => {
    it('hands the failure back instead of alerting when asked to', async () => {
      const settled = await settleMutation(
        create({
          __typename: 'ValidationError',
          code: ErrorCode.ValidationFailed,
          issues: [{ path: 'input.quantity' }],
        }),
        { ...options, present: 'none' },
      );

      expect(alertService.alert).not.toHaveBeenCalled();
      expect(settled.failure).toEqual({
        code: ErrorCode.ValidationFailed,
        field: 'quantity',
        fieldPath: null,
        title: t('labels.error'),
        body: t('errors.field.quantity', { defaultValue: FALLBACK }),
        refusal: {
          kind: 'invalid',
          code: ErrorCode.ValidationFailed,
          field: 'quantity',
          retryAfter: null,
          standing: true,
        },
      });
    });

    it("uses the caller's copy for a code it names", async () => {
      const copy = { title: 'Already pending', body: 'Wait for review.' };
      await settleMutation(
        create({ __typename: 'ConflictError', code: ErrorCode.Conflict }),
        { ...options, copy: { [ErrorCode.Conflict]: copy } },
      );
      expect(alerts()).toEqual([[copy.title, copy.body]]);
    });

    it("heads a generic failure with the caller's title", async () => {
      await settleMutation(create({ __typename: 'ForbiddenError' }), {
        ...options,
        title: 'Could not report',
      });
      expect(alerts()).toEqual([['Could not report', FALLBACK]]);
    });

    it('tells the user how long a rate limit lasts', async () => {
      const limited = new CombinedGraphQLErrors({
        errors: [
          {
            message: SERVER_TEXT,
            extensions: {
              code: TopLevelErrorCode.OperationRateLimited,
              retryAfter: 120,
            },
          },
        ],
      });
      await settleMutation(throwing(limited), options);

      const [[, message]] = alerts();
      expect(message).not.toContain(SERVER_TEXT);
      expect(message).toBe(t('errors.rateLimitMinutes', { count: 2 }));
    });
  });

  it("labels the report with the document's operation and skips it during a known outage", async () => {
    type StoreState = ReturnType<typeof storeApi.getState>;
    await settleMutation(
      throwing(new NetworkRequestError('Network request failed')),
      options,
    );
    expect(reportError).toHaveBeenCalledWith(expect.any(Error), {
      operation: operationNameOf(CreatePantryItemDocument),
    });

    reportError.mockClear();
    storeApi.setState({
      isOnline: false,
      apiReachable: null,
    } as Partial<StoreState>);
    await settleMutation(
      throwing(new NetworkRequestError('Network request failed')),
      options,
    );
    expect(reportError).not.toHaveBeenCalled();
    storeApi.setState({
      isOnline: true,
      apiReachable: true,
    } as Partial<StoreState>);
  });
});
