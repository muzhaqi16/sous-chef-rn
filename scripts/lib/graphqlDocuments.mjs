/**
 * The schema, documents and exclusion rule shared by the cache-coverage
 * scripts, so the check and the readers generator cannot disagree.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import {
  buildSchema,
  getNamedType,
  isInterfaceType,
  isObjectType,
  parse,
} from 'graphql';
import { filesUnder, fromRoot } from './tooling.mjs';

const { OPERATION_ROOTS } = createRequire(import.meta.url)('./sourceRoots.js');

export const SCHEMA_PATH = fromRoot(
  'src',
  'graphql',
  'generated',
  'schema.graphql',
);

/** `id` is every type's cache key (no type policy overrides `keyFields`). */
export const KEY_FIELDS = new Set(['id', '__typename']);

// Resolving types from the schema is what lets nested selections count: a
// field selected inline under a nested object is otherwise invisible.
export function loadSchema(check) {
  if (!existsSync(SCHEMA_PATH)) {
    console.error(
      `✗ ${check}: no schema at ${SCHEMA_PATH}. Run \`npm run codegen\` first.`,
    );
    process.exit(2);
  }
  return buildSchema(readFileSync(SCHEMA_PATH, 'utf8'));
}

/**
 * The app's document trees, the core's first, or the one tree `--src <dir>`
 * names (a test's fixture).
 */
export const documentRoots = (argv = process.argv) => {
  const at = argv.indexOf('--src');
  return at === -1
    ? OPERATION_ROOTS.map(root => fromRoot(root))
    : [resolve(argv[at + 1])];
};

/** Every fragment (by name) and operation under `roots`, tests excluded. */
export function loadDocuments(roots = documentRoots([])) {
  const files = roots.flatMap(root =>
    filesUnder('**/*.graphql', {
      cwd: root,
      exclude: [/(^|\/)(generated|__tests__)(\/|$)/],
    }),
  );
  const fragments = new Map();
  const operations = [];
  for (const file of files) {
    for (const definition of parse(readFileSync(file, 'utf8')).definitions) {
      if (definition.kind === 'FragmentDefinition') {
        fragments.set(definition.name.value, definition);
      } else if (definition.kind === 'OperationDefinition') {
        operations.push({
          kind: definition.operation,
          name: definition.name?.value ?? '(anonymous)',
          ast: definition,
          file,
        });
      }
    }
  }
  return { fragments, operations };
}

/** A type Apollo normalizes, so a response can leave a stale copy of it. */
export const isEntity = type =>
  (isObjectType(type) || isInterfaceType(type)) && 'id' in type.getFields();

/**
 * A field no mutation owes: a connection, kept current by its edge writers
 * (`connection-field-integrity`) since returning a page would replace the list
 * a screen holds; a computed view (analytics, suggestions, a store's learned
 * route, a household's dietary alerts and needs, paid prices, substitutes,
 * an item's and similar products' shelf prices, a product's price comparison, a store's
 * collected prices or stand-in, brand-list matches, a list's price readiness
 * or its cost to go, which the server re-prices on every read; what a pantry
 * covers of a recipe, which moves with the pantry's stock; a stack's
 * stock confidence and the stacks worth a check, judged on the viewer's day)
 * its own screen re-reads; a product's source-record facts (origin, brand owner), which no
 * write changes; or a field one writer owns, which a mutation's snapshot would
 * race.
 */
const VIEWS =
  /Analytics$|^suggestions$|^storeRoute$|^dietaryAlerts$|^dietaryAlternatives$|^dietaryNeeds$|^householdPriceSummary$|^origin$|^brandOwner$|^substitutes$|^storePrices$|^similarStorePrices$|^priceComparison$|^hasCollectedPrices$|^priceStandIn$|^listMatches$|^priceReadiness$|^costToGo$|^stockConfidence$|^stockToConfirm$|^pantryMatch$/;
const OWNED_BY_WRITER = new Set([
  // Follows the given pantry's stacks, which pantry writes change; read only by
  // the barcode lookup, under its own route's pantry.
  'Item.trackingUnit',
  // A notification's payload typed, parsed on every read and fixed once the
  // server writes the row: no mutation changes it.
  'Notification.data',
]);
export const isOwnedElsewhere = (parentType, field) =>
  /Connection$/.test(getNamedType(field.type).name) ||
  VIEWS.test(field.name) ||
  OWNED_BY_WRITER.has(`${parentType.name}.${field.name}`);
