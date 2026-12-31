import type { DocumentNode } from 'graphql';
import { ServerError } from '@apollo/client/errors';
import type { ErrorDisposition } from '#graphql/generated/schemaTypes';
import {
  ErrorCode,
  TopLevelErrorCode,
  UnitDenial,
} from '#graphql/generated/schemaTypes';
import { errorService, isTransportFailure } from '#services/errorService';
import type { Refusal } from '#domain/refusal';
import { isTranslationKey, t, type TranslationKey } from '#i18n';
import { formatQuantityForDisplay, unitLabel } from '#utils/formatQuantity';
import {
  extractMutationPayload,
  firstIssuePath,
  isErrorTypename,
  lastNamedSegment,
  namedSegments,
  refusedElementsOf,
} from '#apollo/utils/mutationPayload';
import { isRecord } from '#utils/isRecord';
import {
  getVersionConflictMessage,
  isVersionConflictCode,
} from '#apollo/utils/versionConflict';
import { getNotFoundMessage } from '#utils/errors/notFoundMessage';
import { presentFailure } from '#utils/errors/presentFailure';
import {
  asDisposition,
  getTopLevelGraphQLError,
} from '#apollo/utils/graphqlErrors';
import { getRateLimitMessage, isRateLimitError } from '#apollo/utils/rateLimit';
import { Telemetry } from '#services/telemetry';
import { operationNameOf } from './documentOperation';
import { refusalOf, refusalOfMember } from './refusal';
import { toastService } from '#services/toastService';
import { isNetworkError } from '#utils/isNetworkError';
import { isOfflineRejectedError } from '#apollo/offlineQueue/OfflineRejectedError';
import {
  isNeedsAccountError,
  NEEDS_ACCOUNT,
} from '#utils/errors/needsAccountError';
import { usesWithoutAccount } from '#store/accessors';
import { isApiUnavailable } from '#store/networkAccessors';

/**
 * Settling a write: the one place a mutation's outcome is read and a failure
 * reported, whichever form the failure arrives in — thrown, resolved as
 * `error`, or returned as a refusal member under `errorPolicy: 'all'`.
 */

export type SettleStatus = 'applied' | 'queued' | 'failed';

/** A failure as the user is told about it. Never the server's `message`. */
export interface SettledFailure {
  code: string | null;
  field: string | null;
  /** A nested field's whole path, as its key (`stockAmountMeasuredUnit`); else null. */
  fieldPath: string | null;
  title: string;
  body: string;
  /** What the server refused; absent when no answer from it arrived. */
  refusal?: Refusal;
}

export interface Settled<TData> {
  status: SettleStatus;
  data: TData | null | undefined;
  failure?: SettledFailure;
  /**
   * An applied batch's first element the server refused, as the person is
   * told it. The rest of the batch landed; that element's rows go.
   */
  refusedElement?: SettledFailure;
  /** Every element it refused, by its place in the request; the first among them. */
  refusedElements?: ReadonlyMap<number, SettledFailure>;
  /** What a failure was thrown or resolved as; absent for a refusal member. */
  error?: unknown;
}

/**
 * The change is yet to reach the server, so what it says of it is still to
 * come. Without an account none is to have it: what the phone shows is all.
 */
export const awaitsServer = ({
  status,
}: Pick<Settled<unknown>, 'status'>): boolean =>
  status === 'queued' && !usesWithoutAccount();

type Code = `${ErrorCode}` | `${TopLevelErrorCode}`;

export interface SettleOptions {
  /** The document the write sends; its operation name labels the report. */
  document: DocumentNode;
  /** The caller's copy for a failure nothing more specific describes. */
  fallback: string;
  /** The heading for that failure; `labels.error` when absent. */
  title?: string;
  /** Copy replacing the default for a refusal with this code. */
  copy?: { readonly [C in Code]?: { title: string; body: string } };
  /** Undoes the local change. Runs once, on any failure. */
  onFailed?: () => void;
  /** Handling a refusal with this code needs besides its message. */
  on?: { readonly [C in Code]?: () => void };
  /** Offered as the conflict alert's Refresh action. */
  onConflictRefresh?: () => void;
  /** Shows the newer version a conflict lost to; the copy then says it is shown. */
  onVersionConflict?: () => void;
  /** A removal: "not found" means the row is already gone, so it applied. */
  removal?: boolean;
  /**
   * `'toast'` shows the failure's body as an error toast; `'none'` leaves it to
   * the caller, via `failure`.
   */
  present?: 'alert' | 'toast' | 'none';
}

interface Failure {
  code: string | null;
  disposition: ErrorDisposition | undefined;
  field: string | null;
  /** The whole path as one copy key: `stockAmount.packages.size` is `stockAmountPackagesSize`. */
  fieldPath: string | null;
  resource: string | null;
  /** `UnitEligibilityError`: the units the operation would take, best first. */
  validUnits: readonly string[];
  denial: string | null;
  /** `InsufficientQuantityError`: what the stack holds, in the unit asked. */
  available: { value: number; unitSymbol: string | null } | null;
  refusal: Refusal | null;
}

type MutationResult<TData> = { data?: TData | null; error?: unknown };

const stringOrNull = (value: unknown): string | null =>
  typeof value === 'string' && value ? value : null;

/** A path inside one of a batch's elements: `items[2].stockAmount` is `stockAmount`. */
const LISTED_IN = /^(?:input\.)?\w+\[\d+\]\.?/;

// A nested input's field gets its own copy, which the last segment alone
// (`size`) cannot name; `input.` is the argument, not part of the field.
const fieldPathKey = (path: string | null | undefined): string | null => {
  const segments = namedSegments(path?.replace(LISTED_IN, ''));
  if (segments[0] === 'input') segments.shift();
  if (segments.length < 2) return null;
  return segments
    .map((part, index) =>
      index === 0 ? part : part.charAt(0).toUpperCase() + part.slice(1),
    )
    .join('');
};

/** The phone held the write back, with no connection or no account to send it. */
const isRefusedOnDevice = (error: unknown): boolean =>
  isOfflineRejectedError(error) || isNeedsAccountError(error);

function failureFromError(error: unknown): Failure {
  // A failure the server gave no verdict on carries no code worth naming; the
  // device's own refusal of a write that needs the server does.
  const code =
    isTransportFailure(error) && !isRefusedOnDevice(error)
      ? null
      : errorService.codeOf(error);
  const topLevel = getTopLevelGraphQLError(error);
  return {
    code,
    disposition: topLevel?.disposition,
    // A scalar refused before any resolver ran names its path here.
    field: lastNamedSegment(topLevel?.field),
    fieldPath: fieldPathKey(topLevel?.field),
    resource: null,
    validUnits: [],
    denial: null,
    available: null,
    refusal: refusalOf(error),
  };
}

function availableOf(available: unknown): Failure['available'] {
  if (!isRecord(available) || typeof available.value !== 'number') return null;
  const { value, unit } = available;
  return {
    value,
    unitSymbol: isRecord(unit) ? stringOrNull(unit.symbol) : null,
  };
}

function failureFromPayload(payload: object): Failure {
  const code = 'code' in payload ? payload.code : undefined;
  const disposition =
    'disposition' in payload ? payload.disposition : undefined;
  const path = firstIssuePath('issues' in payload ? payload.issues : null);
  const resource = 'resource' in payload ? payload.resource : undefined;
  const validUnits = 'validUnits' in payload ? payload.validUnits : undefined;
  const denial = 'denial' in payload ? payload.denial : undefined;
  const field = lastNamedSegment(path);
  return {
    code: stringOrNull(code),
    disposition: asDisposition(disposition),
    field,
    fieldPath: fieldPathKey(path),
    resource: stringOrNull(resource),
    validUnits: Array.isArray(validUnits)
      ? validUnits.filter(unit => typeof unit === 'string')
      : [],
    denial: stringOrNull(denial),
    available: availableOf('available' in payload ? payload.available : null),
    refusal: refusalOfMember(stringOrNull(code), field),
  };
}

const UNIT_DENIAL_COPY: Readonly<Record<UnitDenial, TranslationKey<'common'>>> =
  {
    [UnitDenial.NoRoute]: 'errors.unitDenied.noRoute',
    [UnitDenial.MissingFact]: 'errors.unitDenied.missingFact',
    [UnitDenial.Inexpressible]: 'errors.unitDenied.inexpressible',
  };

const isUnitDenial = (value: string | null): value is UnitDenial =>
  value !== null && value in UNIT_DENIAL_COPY;

/** Why the unit was refused, and the units that would work instead. */
function unitRefusalBody({ denial, validUnits }: Failure): string {
  const reason = isUnitDenial(denial)
    ? t(UNIT_DENIAL_COPY[denial])
    : t('errors.codes.unitInvalid');
  return validUnits.length > 0
    ? t('errors.unitRefusedTryUnits', {
        reason,
        units: validUnits.join(', '),
      })
    : reason;
}

type Classified =
  | { status: 'applied' | 'queued' }
  | { status: 'failed'; failure: Failure; error?: unknown };

// Widened to `string`, like the codes in errorLink: a `Failure.code` is read
// off an untyped channel, so comparing it to the enum member directly is an
// unsafe-enum comparison.
const VALIDATION_UMBRELLA: string = ErrorCode.ValidationFailed;

// One spelling on both channels: a `NotFoundError` member and a thrown error.
export const isGoneCode = (code: string | null): boolean =>
  code === ErrorCode.NotFound;

function classify(
  result: MutationResult<unknown> | undefined,
  thrown: unknown,
  removal: boolean,
): Classified {
  if (!result || result.error) {
    // Apollo resolves `{ data, error }` together when a mutation commits and a
    // field in its selection errors; the payload is the server's verdict.
    const committed = result ? extractMutationPayload(result.data) : null;
    if (committed?.__typename && !isErrorTypename(committed.__typename)) {
      return { status: 'applied' };
    }

    const error = result ? result.error : thrown;
    const failure = failureFromError(error);
    // A gone-code the service never issued — a bare HTTP 404 from a proxy —
    // says nothing about the row. Not queued: a write the queue takes resolves
    // with a null payload instead.
    if (removal && isGoneCode(failure.code) && !ServerError.is(error)) {
      return { status: 'applied' };
    }
    return { status: 'failed', failure, error };
  }
  // The offline queue resolves a queued write with its payload field null.
  const payload = extractMutationPayload(result.data);
  if (!payload) return { status: 'queued' };
  if (!payload.__typename || !isErrorTypename(payload.__typename)) {
    return { status: 'applied' };
  }
  const failure = failureFromPayload(payload);
  if (removal && isGoneCode(failure.code)) return { status: 'applied' };
  return { status: 'failed', failure };
}

/** The outcome alone, with nothing reported — for a caller that only reconciles. */
export function settledStatus(
  result: MutationResult<unknown> | undefined,
  { removal = false }: { removal?: boolean } = {},
): SettleStatus {
  return classify(result, undefined, removal).status;
}

function describe(
  failure: Failure,
  error: unknown,
  options: Omit<SettleOptions, 'document'>,
): SettledFailure {
  const { code, field, fieldPath, resource, available } = failure;
  const named = { code, field, fieldPath };
  const title = options.title ?? t('labels.error');
  const copy: Partial<Record<string, { title: string; body: string }>> =
    options.copy ?? {};
  const override = code ? copy[code] : undefined;
  if (code === ErrorCode.InsufficientQuantity && available) {
    return {
      ...named,
      title: override?.title ?? title,
      body: t('errors.onlyAvailable', {
        amount: formatQuantityForDisplay(available.value),
        unit: unitLabel(
          { symbol: available.unitSymbol },
          { quantity: available.value },
        ),
      }),
    };
  }
  if (override) return { ...named, ...override };

  if (error !== undefined && isRateLimitError(error)) {
    return { ...named, title, body: getRateLimitMessage(error) };
  }
  // Only the version codes mean the row changed since it was read; `CONFLICT`
  // is a state refusal and takes its code's own copy below.
  if (isVersionConflictCode(code)) {
    return {
      ...named,
      title: t('errors.changedElsewhereTitle'),
      body: options.onVersionConflict
        ? t('errors.changedElsewhereLatestShown')
        : getVersionConflictMessage(),
    };
  }
  if (code === TopLevelErrorCode.UnitInvalid) {
    return {
      ...named,
      title: t('errors.invalidUnitTitle'),
      body: unitRefusalBody(failure),
    };
  }
  if (isGoneCode(code)) {
    return {
      ...named,
      title: t('errors.notFoundTitle'),
      body: getNotFoundMessage(resource),
    };
  }
  // Before the field branch: a mapped code names what was refused, the field
  // only where. Over-consuming reports both, and the field would call a valid
  // quantity invalid. VALIDATION_FAILED is the umbrella the field refines.
  if (
    code &&
    code !== VALIDATION_UMBRELLA &&
    errorService.hasUserFriendlyMessage(code)
  ) {
    return {
      ...named,
      title,
      body: errorService.getUserFriendlyMessage(code),
    };
  }
  if (field) {
    // The server names the field, so only the loaded copy can say it has one:
    // the whole path's first, then its last segment's.
    const fieldKey = [fieldPath, field]
      .map(name => (name ? `errors.field.${name}` : null))
      .find(key => key !== null && isTranslationKey(key, 'common'));
    return {
      ...named,
      title,
      body: fieldKey ? t(fieldKey) : options.fallback,
    };
  }
  return {
    ...named,
    title,
    body: code
      ? errorService.getUserFriendlyMessage(code, options.fallback)
      : options.fallback,
  };
}

/**
 * What the person is told of a refusal known by its code and field alone, as
 * the queue keeps one.
 */
export const refusalText = (
  { code, field }: { code?: string; field?: string },
  fallback: string,
): string =>
  describe(
    {
      code: code ?? null,
      disposition: undefined,
      field: field ?? null,
      fieldPath: null,
      resource: null,
      validUnits: [],
      denial: null,
      available: null,
      refusal: null,
    },
    undefined,
    { fallback },
  ).body;

/** An applied batch's refused elements, each described as a refusal member is. */
function refusedOf(
  data: unknown,
  options: SettleOptions,
): Pick<Settled<unknown>, 'refusedElement' | 'refusedElements'> {
  const refusedElements = new Map(
    refusedElementsOf(extractMutationPayload(data), options).map(
      ({ at, failure }) => [
        at,
        describe(failureFromPayload(failure), undefined, options),
      ],
    ),
  );
  const [refusedElement] = refusedElements.values();
  if (!refusedElement) return {};
  Telemetry.increment('mutation_refused_total', 1, {
    operation: operationNameOf(options.document),
    code: refusedElement.code ?? 'none',
  });
  return { refusedElement, refusedElements };
}

/**
 * Quiet ONLY for a network error or the phone's own refusal while
 * `isApiUnavailable` holds: per-call reports during an outage bury real
 * failures.
 */
function reportMutationFailure(error: unknown, operation: string): void {
  if (
    (isNetworkError(error) || isRefusedOnDevice(error)) &&
    isApiUnavailable()
  ) {
    return;
  }
  errorService.reportError(error, { operation });
}

function fail(
  failure: Failure,
  error: unknown,
  options: SettleOptions,
): SettledFailure {
  options.onFailed?.();
  const handlers: Partial<Record<string, () => void>> = options.on ?? {};
  if (failure.code) handlers[failure.code]?.();
  if (isVersionConflictCode(failure.code)) options.onVersionConflict?.();

  const described = describe(failure, error, options);
  const settled = failure.refusal
    ? { ...described, refusal: failure.refusal }
    : described;
  if (options.present === 'none') return settled;
  // A toast has no room for the offer to create an account.
  if (options.present === 'toast' && settled.code !== NEEDS_ACCOUNT) {
    toastService.error(settled.body);
  } else presentFailure(settled, options);
  return settled;
}

export async function settleMutation<TData>(
  run: () => Promise<MutationResult<TData>>,
  options: SettleOptions,
): Promise<Settled<TData>> {
  let result: MutationResult<TData> | undefined;
  let thrown: unknown;
  try {
    result = await run();
  } catch (error) {
    thrown = error;
  }

  const classified = classify(result, thrown, options.removal ?? false);
  if (classified.status !== 'failed') {
    return {
      status: classified.status,
      data: result?.data,
      ...(classified.status === 'applied' && refusedOf(result?.data, options)),
    };
  }

  const failure = fail(classified.failure, classified.error, options);
  const operation = operationNameOf(options.document);
  if ('error' in classified) {
    reportMutationFailure(classified.error, operation);
    const { error } = classified;
    return { status: 'failed', data: result?.data, failure, error };
  }
  // A refusal the server returned is a business outcome, not an app error.
  Telemetry.increment('mutation_refused_total', 1, {
    operation,
    code: classified.failure.code ?? 'none',
  });
  return { status: 'failed', data: result?.data, failure };
}
