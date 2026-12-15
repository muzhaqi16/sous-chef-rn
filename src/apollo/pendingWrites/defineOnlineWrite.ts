import type { DocumentNode } from 'graphql';

/**
 * Why only the server can decide a write: `docs/data-tiers-decision.md`
 * § What works offline. `session` is the transport's own renewal, which defers
 * itself while offline, so it is never refused.
 */
export type OnlineWriteNeed =
  | 'identity'
  | 'session'
  | 'membership'
  | 'accountRemoval'
  | 'upload'
  | 'sharedCatalog'
  | 'serverWork'
  | 'report'
  | 'consent';

/** A write only the server can decide, as the kernel's list holds it. */
export interface OnlineWrite {
  readonly document: DocumentNode;
  readonly needs: OnlineWriteNeed;
}

/** Declares a write only the server can decide: it is never queued. */
export const defineOnlineWrite = (
  document: DocumentNode,
  { needs }: { needs: OnlineWriteNeed },
): OnlineWrite => ({ document, needs });
