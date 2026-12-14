/** Why the server did not do what was asked, under the app's names. */
export type RefusalKind =
  /** The row changed since the device read it. */
  | 'versionConflict'
  /** It names nothing; for a removal, already gone. */
  | 'notFound'
  /** It exists, but the caller has lost its access to it. */
  | 'accessLost'
  /** An input it refused; `field` names it when the server does. */
  | 'invalid'
  /** The day's allowance is spent; `retryAfter` says when it is back. */
  | 'allowanceSpent'
  /** A traffic limit or a server fault: the same ask may pass later. */
  | 'busy'
  /** This build is too old to be answered. */
  | 'upgradeRequired'
  /** A page cursor the server has dropped. */
  | 'staleCursor'
  /** A verdict nothing above names. */
  | 'other';

export interface Refusal {
  kind: RefusalKind;
  /** The server's own code, for copy keyed by code; never shown. */
  code: string | null;
  /** The refused input, as its last named segment (`imageUrl`). */
  field: string | null;
  /** Seconds the server asks the caller to wait; null when it states none. */
  retryAfter: number | null;
  /** The answer stands: sending the same ask again gets the same refusal. */
  standing: boolean;
}
