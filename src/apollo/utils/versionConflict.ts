import { ErrorCode } from '#graphql/generated/schemaTypes';
import { t } from '#i18n';

/**
 * The optimistic-lock failure: one spelling for the union member's `code` and
 * the thrown `extensions.code`. `CONFLICT` refuses on state (already completed,
 * already a member) and is deliberately not it.
 */
const VERSION_CONFLICT_CODE: string = ErrorCode.VersionConflict;

export const isVersionConflictCode = (code: unknown): boolean =>
  code === VERSION_CONFLICT_CODE;

/** The "updated elsewhere" body: the refusal says no more than that. */
export function getVersionConflictMessage(): string {
  return t('errors.codes.versionConflict');
}
