/** `NeedsAccountError`'s code, whose copy says that this needs an account. */
export const NEEDS_ACCOUNT = 'NEEDS_ACCOUNT';

/**
 * What only the server can do, asked for by a person with no account. The
 * phone refused it and nothing was sent, so it is no fault to report.
 */
export class NeedsAccountError extends Error {
  readonly code = NEEDS_ACCOUNT;

  constructor(operationName?: string | null) {
    super(`Needs an account: ${operationName ?? 'this operation'} not sent`);
    this.name = 'NeedsAccountError';
  }
}

/** Matches on `code`, as a transform may break `instanceof` across modules. */
export const isNeedsAccountError = (error: unknown): boolean =>
  (error as { code?: unknown } | null | undefined)?.code === NEEDS_ACCOUNT;
