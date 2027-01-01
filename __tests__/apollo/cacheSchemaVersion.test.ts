// Kept rule test (data loss): docs/rules/README.md § Kept rule tests.
import { readFileSync, readdirSync, existsSync } from 'fs';
import { join } from 'path';
import { createHash } from 'crypto';

/**
 * The persisted Apollo cache is keyed by the SHAPE of what was written, not by
 * the app version that wrote it — see `CURRENT_CACHE_VERSION` in
 * `src/apollo/offline/ApolloCachePersistence.ts`. That stopped every release
 * from wiping a user's offline data, but it moved the decision to a human: the
 * constant now has to be bumped when a change to the type policies makes an
 * old blob unsafe to restore.
 *
 * A hand-maintained constant that nothing checks will drift, and the failure is
 * silent and delayed — a `merge` or `read` running over a value written in the
 * old shape, on someone else's device, after an update.
 *
 * So this test pins every module that decides that shape, by hash. The list is
 * DERIVED from the tree: the policies live with their features now, so a
 * hard-coded list would stop covering the file a change actually lands in.
 *
 * Any edit fails this, and the fix is a decision, not a formality:
 *
 *   - Changed a `merge`/`read` so it can misbehave on old data? Bump
 *     `CURRENT_CACHE_VERSION` (e.g. 'shape-1' → 'shape-2'), which purges once
 *     on upgrade, THEN re-record the hash below.
 *   - Changed `keyArgs`, added a policy, or edited a comment? An old blob is
 *     still safe — stranded field keys are a cache miss and a refetch. Just
 *     re-record the hash.
 *
 * Re-record by running this test: the failure message prints the new hash.
 */
// Lists, pantries, homes, meal plans, templates, the account and its
// notifications are rows: their policies are gone but a line's purchase.
// `shape-10` purges every blob written before the cutover, and no build has
// shipped since. Recipes' and usual stores' list policies went with their
// queries: a stranded key, no purge. The cache stores every answer it is
// handed now that no pending write's answer is marked: no purge. A full read
// is batched (`syncSnapshots`), and no feed answer is cached: no purge. A
// Quantity keeps the readings a narrower answer leaves out (`valueTypePolicies`),
// which shape-12's purge covers. The policies are typed by the schema, and the
// one for a field it lacks is gone: no purge. A scanned pack's facts are keyed
// by the lookup that found it, and an older key is only a miss: no purge. A
// recipe's pantry match is keyed without its day, and by the diets it was
// judged by; an older key is a miss: no purge. The recipe suggestions are keyed
// by their meal too: no purge. A plan's meals and the templates' use are keyed
// without their page, and an older key is a miss: no purge.
const REVIEWED_CACHE_POLICY_HASH = 'bf5c7ce6e2de981c';

const FEATURES = join('src', 'features');

/** Every module that decides the persisted shape, in a stable order. */
const shapeFiles = (): string[] => {
  const featurePolicies = readdirSync(FEATURES, { withFileTypes: true })
    .filter(e => e.isDirectory())
    .map(e => join(FEATURES, e.name, 'cache', 'typePolicies.ts'))
    .filter(existsSync)
    .sort();
  return [
    join('src', 'apollo', 'cache.ts'),
    join('src', 'apollo', 'cacheFieldPolicies.ts'),
    join('src', 'apollo', 'valueTypePolicies.ts'),
    join('src', 'apollo', 'feed', 'feedTypePolicies.ts'),
    // The assembly, not just the parts: dropping a feature from
    // `FEATURE_TYPE_POLICIES` uninstalls every policy it declares while the
    // file holding them is untouched, so the hash would not move.
    join('src', 'features', 'registry.cache.ts'),
    ...featurePolicies,
  ];
};

/**
 * The bump itself, pinned separately: a policy change and a server-side
 * redefinition are different reasons to purge, and only the first moves the
 * hash above. Without this, a bump made for the second reason is invisible.
 */
// shape-14: the API's 5.0.0-d712610 renames the edit suggestion's types under
// a field the client still reads (`ItemSuggestionSubmission` then,
// `ItemEditSuggestionSubmission` now), which an old blob would hand My Reports
// as a kind it does not know.
// shape-13: the API's units release gives every figure its unit
// (`PantryItem.heldQuantity` a number then, a Quantity now).
// shape-12: the API's vocabulary release keeps field names with a new shape
// (`ShoppingListItem.quantity` a number then, a Quantity now), which an old
// blob would hand a reader as the old value.
// shape-11: local writes hold no layer in Apollo's cache any more, so a blob
// holding one is not restored.
// shape-10: the API's group 10 contract (money as CurrencyAmount, typed
// steps, list orderBy, reads under `me`) redefines what an old blob holds, so
// the cutover starts every device fresh.
// shape-9: `StorageLocation` gained a `version` and every read selects it, so a
// location cached without one reads as incomplete offline. Purges those rows,
// which no local write may stand in for (a version is never invented).
const REVIEWED_CACHE_VERSION = 'shape-14';

/**
 * The API contract the persisted cache and the stored queue were last reviewed
 * against. A new contract can reshape what either holds, and moves no client
 * file the hash covers. A breaking one bumps `CURRENT_CACHE_VERSION` and
 * `QUEUE_FORMAT` (`src/apollo/offlineQueue/queueStore.ts`); then record the
 * package here.
 */
const REVIEWED_API_SCHEMA = '5.7.0-9c8506c-s20e38f8a8afc0d51';

it('the stored shapes were reviewed against the installed API contract', () => {
  const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as {
    devDependencies: Record<string, string>;
  };

  expect(manifest.devDependencies['@muzhaqi16/api-schema']).toBe(
    REVIEWED_API_SCHEMA,
  );
});

it('the persisted cache version matches the decision recorded here', () => {
  const source = readFileSync(
    join('src', 'apollo', 'offline', 'ApolloCachePersistence.ts'),
    'utf8',
  );
  const declared = /const CURRENT_CACHE_VERSION = '([^']+)'/.exec(source)?.[1];

  expect(declared).toBe(REVIEWED_CACHE_VERSION);
});

it('the cache policies have not changed without the persisted-shape decision being made', () => {
  const files = shapeFiles();
  // Guards against the derivation silently matching nothing: seven features
  // declare policies today.
  expect(files.length).toBeGreaterThanOrEqual(9);

  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(file);
    hash.update(readFileSync(file));
  }
  const actual = hash.digest('hex').slice(0, 16);

  expect(actual).toBe(REVIEWED_CACHE_POLICY_HASH);
});
