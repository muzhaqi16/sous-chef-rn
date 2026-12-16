/**
 * Pins that the INSTALLED Apollo keeps a refusal's code on each of
 * `CombinedGraphQLErrors.errors`, never on its response-level `extensions`:
 * `readVerdict` (`../queueErrorPolicy.ts`) reads the code from each error.
 */
import { CombinedGraphQLErrors } from '@apollo/client/errors';

describe('a CombinedGraphQLErrors from a refusal', () => {
  it('carries the code on its error, not on the response-level extensions', () => {
    const error = new CombinedGraphQLErrors({
      errors: [{ message: 'Refused', extensions: { code: 'FORBIDDEN' } }],
    });

    expect(error.extensions?.code).toBeUndefined();
    expect(error.errors[0]?.extensions?.code).toBe('FORBIDDEN');
  });
});
