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
    const error = await Promise.resolve()
      .then(() =>
        subscribe({
          schema,
          document: parse('subscription { probe }'),
          rootValue: { probe: () => true },
        }),
      )
      .then(
        () => undefined,
        (rejection: unknown) => rejection,
      );

    expect(error).toBeInstanceOf(Error);
    expect(
      isNonIterableSubscriptionResolver(
        error instanceof Error ? error : undefined,
      ),
    ).toBe(true);
  });
});
