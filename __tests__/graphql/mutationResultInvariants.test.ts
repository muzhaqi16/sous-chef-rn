/**
 * Guard the schema invariant `appliedPayload` and `settleMutation` derive their
 * answer from.
 *
 * `src/utils/errors/mutationPayload.ts` takes ONLY the mutation result. It
 * takes neither the payload field name nor the expected success `__typename` as
 * a string, because neither is checkable against the schema — and a stale one
 * fails in the worst direction, silently classifying every write as failed and
 * reverting its optimistic change forever. Both facts are derivable instead:
 *
 *   1. WHICH FIELD holds the payload — every mutation operation selects exactly
 *      one top-level field (the `mutationRootFieldCount` lint entry), so it's
 *      the single non-`__typename` entry in `data`.
 *   2. WHETHER THAT PAYLOAD IS SUCCESS — its `__typename` doesn't end in
 *      `Error`, because every mutation result union has exactly one non-`Error`
 *      member besides `AlreadyApplied`, the resend of an applied write that
 *      answers no payload.
 *
 * The second is a convention, not something GraphQL enforces. Apollo's own
 * errors-as-data guidance recommends exactly this shape ("a single success
 * type" plus error types sharing an interface), and this API follows it — but a
 * schema is free to break it, and the failure would be silent at runtime. So it
 * is asserted here: if the API ever ships a result union with two payload
 * members, this test names the rule that broke instead of letting creates
 * quietly misclassify.
 *
 * Reads the generated SDL, so run `npm run codegen` first if the schema is stale.
 */
import { readFileSync } from 'fs';
import { join, resolve } from 'path';
import {
  parse,
  Kind,
  type TypeNode,
  type DocumentNode,
  type UnionTypeDefinitionNode,
} from 'graphql';
// The production rule itself, so this guards the code rather than a restatement
// of it that could be relaxed independently.
import {
  ALREADY_APPLIED,
  isErrorTypename,
} from '#apollo/utils/mutationPayload';

const SRC = resolve(__dirname, '..', '..', 'src');
const SCHEMA_PATH = join(SRC, 'graphql', 'generated', 'schema.graphql');

const schemaDoc: DocumentNode = parse(readFileSync(SCHEMA_PATH, 'utf8'), {
  noLocation: true,
});

/** Strips `!` and `[]` wrappers down to the named type. */
function namedType(type: TypeNode): string {
  if (type.kind === Kind.NON_NULL_TYPE || type.kind === Kind.LIST_TYPE) {
    return namedType(type.type);
  }
  return type.name.value;
}

const unions = new Map<string, UnionTypeDefinitionNode>();
/** Mutation field name → the named type it returns. */
const mutationReturns = new Map<string, string>();

for (const def of schemaDoc.definitions) {
  if (def.kind === Kind.UNION_TYPE_DEFINITION) {
    unions.set(def.name.value, def);
  } else if (
    def.kind === Kind.OBJECT_TYPE_DEFINITION &&
    def.name.value === 'Mutation'
  ) {
    for (const field of def.fields ?? []) {
      mutationReturns.set(field.name.value, namedType(field.type));
    }
  }
}

/** The union types actually returned by a mutation — not every union in the schema. */
const mutationResultUnions = [...new Set(mutationReturns.values())]
  .filter(name => unions.has(name))
  .sort();

const fmt = (lines: string[]) => lines.map(l => `  • ${l}`).join('\n');

describe('mutation result invariants', () => {
  it('every mutation result union has exactly one payload member', () => {
    const violations = mutationResultUnions
      .map(name => {
        const members = (unions.get(name)?.types ?? []).map(t => t.name.value);
        const payloads = members.filter(
          m => !isErrorTypename(m) && m !== ALREADY_APPLIED,
        );
        return { name, payloads };
      })
      .filter(u => u.payloads.length !== 1)
      .map(
        u =>
          `${u.name} → ${u.payloads.length} payload members: ${
            u.payloads.join(', ') || '(none)'
          }`,
      );

    if (violations.length > 0) {
      throw new Error(
        `${violations.length} mutation result union(s) break the single-success-member rule.\n` +
          `appliedPayload treats a __typename that is neither an Error nor AlreadyApplied as ` +
          `the payload, so a union ` +
          `with two payload members would classify the wrong one as the create's result, and one ` +
          `with none would classify every outcome as a refusal. Either restore the convention in ` +
          `the API, or give appliedPayload an explicit success typename again for these:\n` +
          fmt(violations),
      );
    }
    expect(violations).toEqual([]);
  });

  it('found a schema to validate (sanity)', () => {
    expect(mutationReturns.size).toBeGreaterThan(0);
    expect(mutationResultUnions.length).toBeGreaterThan(0);
  });
});
