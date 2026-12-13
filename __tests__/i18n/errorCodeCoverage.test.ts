import { mergedLocale } from '#/test-utils/mergedLocales';
import { ErrorCode, TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import { errorService } from '#services/errorService';

/**
 * Every error code the schema declares resolves to localized copy.
 *
 * `ERROR_MESSAGE_KEY_SUFFIXES` is typed by the generated enums and by
 * `KeyUnder<'errors.codes'>`, so a code without an entry, an entry for a code
 * the API cannot send, or a suffix naming no copy fails the typecheck. This
 * holds what the types cannot: no code a user can meet reads as "an unexpected
 * error" or as nothing.
 */

const SCHEMA_CODES = [
  ...new Set([
    ...Object.values(ErrorCode),
    ...Object.values(TopLevelErrorCode),
  ]),
].sort();

describe('every schema error code has localized copy', () => {
  const en = mergedLocale('en') as {
    errors: { codes: Record<string, string> };
  };

  it('the enums are actually populated', () => {
    // A guard on the guard: an import that resolved to an empty object would
    // otherwise make this suite pass by testing nothing.
    expect(SCHEMA_CODES.length).toBeGreaterThan(20);
  });

  it.each(SCHEMA_CODES.map(code => [code]))('%s resolves', code => {
    const message = errorService.getUserFriendlyMessage(code);

    expect(message).not.toBe(en.errors.codes.unexpected);
    expect(message).toBeTruthy();
  });
});
