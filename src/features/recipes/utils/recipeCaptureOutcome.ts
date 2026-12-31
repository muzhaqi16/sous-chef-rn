import type { TranslationKey } from '#i18n';
import type { Translate } from '#i18n/types';
import type { Refusal } from '#domain/refusal';
import { errorCopy } from '#services/errorService';
import type {
  CaptureFailure,
  CaptureField,
  CaptureStatus,
  CaptureSummary,
  CaptureWarningCode,
  MeasurementBasis,
} from '#features/recipes/domain/capture';

const UNAVAILABLE: TranslationKey<'recipes'> =
  'recipes.captureFailedUnavailable';

// Exhaustive, so a code the app adds fails to compile until it is placed.
const FAILURE_KEY: Record<CaptureFailure, TranslationKey<'recipes'>> = {
  UNREACHABLE_URL: 'recipes.captureFailedUnreachable',
  UNSUPPORTED_PAGE: 'recipes.captureFailedUnsupportedPage',
  NO_RECIPE: 'recipes.captureFailedNoRecipe',
  TRUNCATED: 'recipes.captureFailedUnreadable',
  INVALID_ANSWER: 'recipes.captureFailedUnreadable',
  READ_FAILED: 'recipes.captureFailedUnreadable',
  PHOTO_REFUSED: 'recipes.captureFailedPhotoRefused',
  PHOTO_STORAGE: 'recipes.captureFailedPhotoStorage',
  CALLER_GONE: UNAVAILABLE,
  DEADLINE_PASSED: UNAVAILABLE,
  MODEL_DOWN: UNAVAILABLE,
  NO_MODEL: UNAVAILABLE,
  NO_SERVICE: UNAVAILABLE,
  NO_WORKER: UNAVAILABLE,
  QUEUE_UNAVAILABLE: UNAVAILABLE,
  REQUEST_REFUSED: UNAVAILABLE,
  SERVICE_ERROR: UNAVAILABLE,
  SERVICE_LACKS_RECIPES: UNAVAILABLE,
  SERVICE_REFUSED_TOKEN: UNAVAILABLE,
  SERVICE_TIMEOUT: UNAVAILABLE,
  SERVICE_UNREACHABLE: UNAVAILABLE,
  UNKNOWN: UNAVAILABLE,
};

export const CAPTURE_WARNING_KEY: Record<
  CaptureWarningCode,
  TranslationKey<'recipes'>
> = {
  UNGROUNDED_LINE: 'recipes.captureWarningUngrounded',
  LOW_TEXT: 'recipes.captureWarningLowText',
  CONTENT_CLAMPED: 'recipes.captureWarningClamped',
};

export const MEASUREMENT_BASIS_KEY: Record<
  MeasurementBasis,
  TranslationKey<'recipes'>
> = {
  PAGE_LANGUAGE: 'recipes.unitsReadByPageLanguage',
  SITE_DOMAIN: 'recipes.unitsReadBySiteDomain',
  CALLER_LANGUAGE: 'recipes.unitsReadByCallerLocale',
  USER_SETTING: 'recipes.unitsReadByUserSetting',
  DEFAULT: 'recipes.unitsReadByDefault',
};

// A newer server can send a code this build was compiled without.
const isKnownFailure = (code: string): code is CaptureFailure =>
  Object.hasOwn(FAILURE_KEY, code);

export type CaptureOutcome =
  | {
      kind: 'saved';
      /** Null once the user deleted it. */
      recipe: { id: string } | null;
      /** The title as read; the recipe's row names it where the device holds it. */
      draftName: string | null;
      wasAlreadySaved: boolean;
    }
  | { kind: 'incomplete' }
  | { kind: 'failed'; copy: TranslationKey<'recipes'> };

/** A capture the server never answered for, or past its deadline. */
export const UNANSWERED_CAPTURE: CaptureOutcome = {
  kind: 'failed',
  copy: UNAVAILABLE,
};

/** A capture as the API answers it, in the app's names. */
export const captureSummaryOf = (capture: {
  status: CaptureStatus;
  wasAlreadySaved: boolean;
  failureReason: CaptureFailure | null;
  recipe: { id: string } | null;
  draft: { name: string | null } | null;
}): CaptureSummary => ({
  status: capture.status,
  wasAlreadySaved: capture.wasAlreadySaved,
  failureReason: capture.failureReason,
  recipe: capture.recipe,
  draft: capture.draft,
});

/** How a capture ended; undefined while it is still reading. */
export function captureOutcomeOf(
  capture: CaptureSummary,
): CaptureOutcome | undefined {
  switch (capture.status) {
    case 'PENDING':
      return undefined;
    case 'SAVED':
      return {
        kind: 'saved',
        recipe: capture.recipe,
        draftName: capture.draft?.name ?? null,
        wasAlreadySaved: capture.wasAlreadySaved,
      };
    case 'INCOMPLETE':
      return { kind: 'incomplete' };
    case 'FAILED':
    case 'UNAVAILABLE': {
      const { failureReason: failure } = capture;
      return {
        kind: 'failed',
        copy:
          failure && isKnownFailure(failure)
            ? FAILURE_KEY[failure]
            : UNAVAILABLE,
      };
    }
  }
}

// Keyed by the fields a refusal can name, so one the app adds fails to compile until placed.
const CAPTURE_FIELDS: Record<CaptureField, true> = {
  url: true,
  text: true,
  photos: true,
  sourceUrl: true,
};

const isCaptureField = (field: string): field is CaptureField =>
  Object.hasOwn(CAPTURE_FIELDS, field);

/**
 * What to do with the answer to a create: poll a capture still reading, settle
 * one a replay or a fast worker already finished, report a refusal (on its
 * field where it names one), wait out the daily allowance, or send again.
 */
export type CaptureCreateResult =
  | { kind: 'poll' }
  | { kind: 'settle'; outcome: CaptureOutcome }
  | { kind: 'refused'; field: CaptureField | null; error: unknown }
  | { kind: 'limited' }
  | { kind: 'resend' };

export function classifyCaptureCreate({
  accepted,
  capture,
  refusedField,
  refusal,
  error,
}: {
  accepted: boolean;
  /** The capture the payload wrote to the cache, if it did. */
  capture: CaptureSummary | null;
  refusedField: string | null;
  /** What the server refused, in the app's terms; null when no answer arrived. */
  refusal: Refusal | null;
  error: unknown;
}): CaptureCreateResult {
  if (accepted) {
    const outcome = capture ? captureOutcomeOf(capture) : undefined;
    return outcome ? { kind: 'settle', outcome } : { kind: 'poll' };
  }
  if (refusal?.kind === 'allowanceSpent') return { kind: 'limited' };
  // A refusal, in the payload or not, stands; one that never arrived does not.
  if (error === undefined || refusal?.standing) {
    const field =
      refusedField !== null && isCaptureField(refusedField)
        ? refusedField
        : null;
    return { kind: 'refused', field, error };
  }
  return { kind: 'resend' };
}

/** A capture that did not start: the day's allowance is spent, or it was refused. */
export type CaptureNotStarted = Extract<
  CaptureCreateResult,
  { kind: 'refused' | 'limited' }
>;

/**
 * Why a capture did not start, in words, and the input it lands on, where the
 * person can fix it; no field, and it is about the capture as a whole.
 */
export function captureRefusal(
  outcome: CaptureNotStarted,
  t: Translate<'recipes'>,
  /** The page's text can be pasted in place of a link the API refuses. */
  { textAllowed = false }: { textAllowed?: boolean } = {},
): { field: CaptureField | null; message: string } {
  if (outcome.kind === 'limited') {
    return { field: null, message: t('recipes.captureLimited') };
  }
  const { field } = outcome;
  switch (field) {
    case 'url':
      return {
        field,
        message: textAllowed
          ? t('recipes.captureLinkRefused')
          : t('recipes.captureLinkUnreadable'),
      };
    case 'text':
      return { field, message: t('recipes.captureTextTooLong') };
    case 'sourceUrl':
      return { field, message: t('recipes.captureLinkInvalid') };
    case 'photos':
      return { field, message: t('recipes.capturePhotosRefused') };
    case null:
      return { field, message: errorCopy(outcome.error, t, t(UNAVAILABLE)) };
  }
}
