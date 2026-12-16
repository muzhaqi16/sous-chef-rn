/**
 * Pins each message contract to what the INSTALLED library produces, by driving
 * the library rather than restating its wording. `GraphQLWsLink`'s socket-close
 * message is pinned beside the link (`wsLinkCloseMessage.library.test.ts`).
 */
import { buildSchema, parse, subscribe } from 'graphql';
import { isNonIterableSubscriptionResolver } from '../libraryErrorMessages';

describe('graphql-js subscribe with a non-iterable resolver', () => {
  it('is recognised', async () => {
    const schema = buildSchema(
      'type Query { ok: Boolean } type Subscription { probe: Boolean }',
    );
    const result = await subscribe({
      schema,
      document: parse('subscription { probe }'),
      rootValue: { probe: () => true },
    });
    const [error] = 'errors' in result ? result.errors ?? [] : [];

    expect(error).toBeInstanceOf(Error);
    expect(isNonIterableSubscriptionResolver(error)).toBe(true);
  });
});
