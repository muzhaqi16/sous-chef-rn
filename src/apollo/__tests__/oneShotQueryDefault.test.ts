import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { APOLLO_DEFAULT_OPTIONS } from '../defaultOptions';

/**
 * A one-shot `client.query()` reads the cache first, so it works offline unless
 * its caller says otherwise.
 *
 * `network-only` as the DEFAULT made every imperative read offline-hostile by
 * omission: a caller that named no policy could not answer from a warm cache,
 * which is the opposite of what the rest of the client is arranged to do. The
 * callers that genuinely need fresh data — device rows, credential lists, a
 * search whose whole point is the server's answer — say so, and this test keeps
 * that a decision rather than a default.
 */
const SRC = join(__dirname, '..', '..');

const walk = (dir: string, out: string[] = []): string[] => {
  for (const entry of readdirSync(dir)) {
    if (entry === '__tests__' || entry === '__mocks__') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(entry) && !/\.(generated|test)\./.test(entry)) {
      out.push(full);
    }
  }
  return out;
};

/** Sites that deliberately go to the network, with why. */
const NETWORK_ONLY_CALLERS: Record<string, string> = {
  'apollo/pendingWrites/conflictRead.ts':
    'a stale write is judged by the row as the server holds it now',
  'hooks/utils/fetchPage.ts':
    'a page is never answered from the list the cache already merged',
  'features/notifications/hooks/useNotifications.ts':
    'reseeds the unread count from the server, which owns it',
  'features/mealPlan/hooks/useGenerateShoppingList.ts':
    'picks up ingredient links a server job wrote after the plan was cached',
  'features/auth/hooks/useVerifyEmail.ts':
    "confirms the signed-in account's verification, which the cache holds stale",
  'features/home/hooks/useJoinHomeByCode.ts':
    'loads the joined home into a list no screen may be watching',
  'features/pantry/hooks/useHybridSearch.ts':
    'the server leg of a hybrid search; the local leg already answered',
  'services/biometric/deviceCredential.ts':
    'device credentials must not be read stale',
  'apollo/offlineQueue/queueManager.ts':
    "a unit's current id, asked after a refusal named the cached one retired",
  'services/subscriptions/fetchEventEntity.ts':
    'reads back the entity an event just named',
  'hooks/data/useDataPreloading.ts':
    'a time-to-live refresh; a cached answer must not be stamped fresh',
  'features/catalog/hooks/useUnitAutocomplete.ts':
    'a time-to-live refresh; a cached answer must not be stamped fresh',
  'apollo/utils/unitSystemAnswers.ts':
    'what SYSTEM means after a locale change; the cached answer is the old one',
  'features/shoppingList/offline/listFeed.ts':
    "a feed pull or full read is the server's answer; a cached one replays the last page",
  'features/pantry/offline/pantryFeed.ts':
    'a feed pull or full read, and the summary re-read for counts a pull never carries',
  'features/recipes/hooks/useRecipeIngredientMatching.ts':
    "a cook's rows past its answer's page, while it is still the recipe's newest log",
  'features/shoppingList/cache/copySource.ts':
    'loads the lines a copy lacks; a cached answer is the page it found short',
  'features/home/offline/homeFeed.ts':
    'a feed pull or full read, and the summary that lists new rows with the values and people a pull never carries',
};

describe('the one-shot query default', () => {
  it('is cache-first', () => {
    expect(APOLLO_DEFAULT_OPTIONS.query?.fetchPolicy).toBe('cache-first');
    expect(APOLLO_DEFAULT_OPTIONS.query?.errorPolicy).toBe('all');
  });

  it('marks a read no watcher waits on', () => {
    expect(APOLLO_DEFAULT_OPTIONS.query?.context).toEqual({ oneShot: true });
    expect(APOLLO_DEFAULT_OPTIONS.watchQuery?.context).toBeUndefined();
  });

  it('is what a caller gets when it names no policy', () => {
    const unexplained: string[] = [];

    for (const file of walk(SRC)) {
      const source = readFileSync(file, 'utf8');
      if (!/\.query\(\{/.test(source)) continue;
      if (!/fetchPolicy:\s*'network-only'/.test(source)) continue;

      const relative = file.slice(SRC.length + 1);
      if (!NETWORK_ONLY_CALLERS[relative]) unexplained.push(relative);
    }

    expect(unexplained).toEqual([]);
  });

  it('keeps no note for a caller that stopped opting out', () => {
    const stale = Object.keys(NETWORK_ONLY_CALLERS).filter(relative => {
      const source = readFileSync(join(SRC, relative), 'utf8');
      return !/fetchPolicy:\s*'network-only'/.test(source);
    });

    expect(stale).toEqual([]);
  });
});
