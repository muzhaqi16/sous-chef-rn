import { type InMemoryCache, gql } from '@apollo/client';
import type { EntityKey } from '../entityKey';
import { chainEntityWrite } from '../entityWriteChain';
import { seedFragment } from '#/test-utils/apolloMockProvider';
import { makeCache } from '#apollo/cache';
import { MEAL_PLAN_TABLE } from '#entities/mealPlan/mealPlanRows.generated';

const PlanVersion = gql`
  fragment EntityWriteChainVersion on MealPlan {
    id
    version
  }
`;

const plan: EntityKey = { __typename: 'MealPlan', id: 'plan-1' };

const cacheAt = (version: number) => {
  const cache = makeCache();
  writeVersion(cache, version);
  return cache;
};

const writeVersion = (
  cache: InMemoryCache,
  version: number,
  entity: EntityKey = plan,
) =>
  seedFragment(cache, {
    fragment: PlanVersion,
    data: { ...entity, version },
  });

const deferred = () => {
  let resolve: () => void = () => {};
  let reject: (error: Error) => void = () => {};
  const promise = new Promise<void>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });
  return { promise, resolve, reject };
};

describe('chainEntityWrite', () => {
  it('sends a second write once the first settles, at the version its answer wrote', async () => {
    const cache = cacheAt(3);
    const sent: number[] = [];
    const answer = deferred();

    const first = chainEntityWrite(
      cache,
      plan,
      MEAL_PLAN_TABLE,
      async version => {
        sent.push(version);
        await answer.promise;
        writeVersion(cache, 4);
        return 'first';
      },
    );
    const second = chainEntityWrite(cache, plan, MEAL_PLAN_TABLE, version => {
      sent.push(version);
      return Promise.resolve('second');
    });
    await Promise.resolve();
    expect(sent).toEqual([3]);

    answer.resolve();
    await expect(first).resolves.toBe('first');
    await expect(second).resolves.toBe('second');
    expect(sent).toEqual([3, 4]);
  });

  it('sends the next write after one that failed', async () => {
    const cache = cacheAt(3);
    const answer = deferred();

    const first = chainEntityWrite(
      cache,
      plan,
      MEAL_PLAN_TABLE,
      () => answer.promise,
    );
    const second = chainEntityWrite(cache, plan, MEAL_PLAN_TABLE, version =>
      Promise.resolve(version),
    );
    answer.reject(new Error('offline'));

    await expect(first).rejects.toThrow('offline');
    await expect(second).resolves.toBe(3);
  });

  it('holds no write to another entity', async () => {
    const other: EntityKey = { ...plan, id: 'plan-2' };
    const cache = cacheAt(3);
    writeVersion(cache, 7, other);
    const sent: string[] = [];

    void chainEntityWrite(cache, plan, MEAL_PLAN_TABLE, () => {
      sent.push('plan-1');
      return new Promise(() => {});
    });
    void chainEntityWrite(cache, other, MEAL_PLAN_TABLE, version => {
      sent.push(`plan-2@${version}`);
      return Promise.resolve();
    });

    expect(sent).toEqual(['plan-1', 'plan-2@7']);
  });
});
