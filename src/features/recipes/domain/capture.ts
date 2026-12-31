import type { Diet } from '#domain/diet';
import type { IngredientUnit } from '#entities/recipe/domain/recipe';
import type { RecipeCategory } from '#entities/recipe/domain/recipeCategories';
import type { RecipeStepContent } from './recipeContent';

/** An ingredient line the API read from text: a paste, or a capture's draft. */
export interface ReadIngredientLine {
  /** The line as written, kept so the person can match it. */
  readonly originalText: string | null;
  readonly name: string;
  /** Null when the line states no amount ("salt, to taste"). */
  readonly quantity: number | null;
  readonly unit: IngredientUnit | null;
  readonly preparation: string | null;
  readonly note: string | null;
  readonly isOptional: boolean;
  readonly section: string | null;
  /** The catalog item, only where the line names it confidently. */
  readonly item: { readonly id: string } | null;
}

/** A capture's line, with the catalog items it proposed where it linked none. */
export interface CaptureLine extends ReadIngredientLine {
  readonly candidates: readonly {
    readonly item: { readonly id: string; readonly name: string };
  }[];
}

/** What a capture read of a recipe, to fill a new one. */
export interface CaptureDraft {
  readonly name: string | null;
  readonly description: string | null;
  /** The page's photo, staged on the server as an upload; it expires a day after the capture. */
  readonly imageUploadKey: string | null;
  readonly servings: number | null;
  readonly prepTimeMinutes: number | null;
  readonly cookTimeMinutes: number | null;
  /** One serving's calories, the course and the diets, each as the page states it. */
  readonly caloriesPerServing: number | null;
  readonly category: RecipeCategory | null;
  readonly diets: readonly Diet[];
  /** Who the page credits. */
  readonly authorName: string | null;
  /** The publisher or site the page names. */
  readonly sourceName: string | null;
  readonly lines: readonly CaptureLine[];
  readonly steps: readonly RecipeStepContent[];
}

/** Where a capture stands, by the API's names. */
export type CaptureStatus =
  | 'PENDING'
  | 'SAVED'
  | 'INCOMPLETE'
  | 'FAILED'
  | 'UNAVAILABLE';

/** Why a capture failed, by the API's names. */
export type CaptureFailure =
  | 'CALLER_GONE'
  | 'DEADLINE_PASSED'
  | 'INVALID_ANSWER'
  | 'MODEL_DOWN'
  | 'NO_MODEL'
  | 'NO_RECIPE'
  | 'NO_SERVICE'
  | 'NO_WORKER'
  | 'PHOTO_REFUSED'
  | 'PHOTO_STORAGE'
  | 'QUEUE_UNAVAILABLE'
  | 'READ_FAILED'
  | 'REQUEST_REFUSED'
  | 'SERVICE_ERROR'
  | 'SERVICE_LACKS_RECIPES'
  | 'SERVICE_REFUSED_TOKEN'
  | 'SERVICE_TIMEOUT'
  | 'SERVICE_UNREACHABLE'
  | 'TRUNCATED'
  | 'UNKNOWN'
  | 'UNREACHABLE_URL'
  | 'UNSUPPORTED_PAGE';

/** What a capture's read warned of, by the API's names. */
export type CaptureWarningCode =
  | 'CONTENT_CLAMPED'
  | 'LOW_TEXT'
  | 'UNGROUNDED_LINE';

/** How a capture chose the region it read measures in, by the API's names. */
export type MeasurementBasis =
  | 'CALLER_LANGUAGE'
  | 'DEFAULT'
  | 'PAGE_LANGUAGE'
  | 'SITE_DOMAIN'
  | 'USER_SETTING';

/** What a capture's ending is read from. */
export interface CaptureSummary {
  readonly status: CaptureStatus;
  readonly wasAlreadySaved: boolean;
  /** A newer server can send a code this build was compiled without. */
  readonly failureReason: CaptureFailure | null;
  /** Null once the person deleted it. */
  readonly recipe: { readonly id: string } | null;
  readonly draft: { readonly name: string | null } | null;
}

/** A capture that ended: its draft, and what its read can still tell. */
export interface FinishedCapture {
  readonly draft: CaptureDraft | null;
  readonly warnings: readonly { readonly code: CaptureWarningCode }[];
  /** The region measures were read in, and how it was chosen. */
  readonly measurementRegion: {
    readonly region: string;
    readonly basis: MeasurementBasis;
  } | null;
}

/** The inputs a capture is sent with that a refusal can name. */
export type CaptureField = 'url' | 'text' | 'photos' | 'sourceUrl';

/** What a capture is made from. */
export type CaptureRequest =
  | { readonly source: 'url'; readonly url: string }
  | {
      readonly source: 'text';
      readonly text: string;
      readonly sourceUrl?: string;
    }
  | { readonly source: 'photo'; readonly photoKeys: readonly string[] };
