/**
 * graphql-codegen plugin: every mutation the build declares, keyed by operation
 * name, for the offline queue, which sends a stored write as this build's
 * document for its operation. Each entry is a getter, so Metro's inline
 * requires load only the documents a stored queue names. Also every payload
 * field a batch answers its elements in, read from the schema; each Mutation
 * field's offline class, read from the installed API schema package; every
 * query's name; and a type that compiles only while each Mutation result union
 * has one payload member.
 *
 * CommonJS: codegen loads a local plugin with `require`.
 */
const fs = require('node:fs');
const path = require('node:path');
const {
  Kind,
  getNamedType,
  isInterfaceType,
  isListType,
  isNonNullType,
  isObjectType,
} = require('graphql');

/** Fields that list an object type implementing `BatchElementOutcome`. */
const elementResultFields = schema => {
  const elementResult = schema.getType('BatchElementOutcome');
  if (!isInterfaceType(elementResult)) {
    throw new Error('The schema has no BatchElementOutcome interface');
  }
  const fields = new Set();
  for (const type of Object.values(schema.getTypeMap())) {
    if (!isObjectType(type) || type.name.startsWith('__')) continue;
    for (const field of Object.values(type.getFields())) {
      const listed = isNonNullType(field.type) ? field.type.ofType : field.type;
      const element = getNamedType(field.type);
      if (
        isListType(listed) &&
        isObjectType(element) &&
        element.getInterfaces().includes(elementResult)
      ) {
        fields.add(field.name);
      }
    }
  }
  return [...fields].sort();
};

const OFFLINE_CLASSES =
  'node_modules/@muzhaqi16/api-schema/offline-classes.json';
const CLASSES = ['SAFE', 'REVIEW', 'ONLINE_ONLY'];

/** Each Mutation field's offline class, from `file` (relative to the working directory). */
const offlineClasses = file => {
  const classes = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), file), 'utf8'),
  );
  for (const [field, offlineClass] of Object.entries(classes)) {
    if (!CLASSES.includes(offlineClass)) {
      throw new Error(`${file} classes ${field} as ${String(offlineClass)}`);
    }
  }
  return classes;
};

/** Every named operation of `kind` in `documents`, sorted, each once. */
const operationNames = (documents, kind) =>
  [
    ...new Set(
      documents.flatMap(({ document }) =>
        document.definitions.flatMap(definition =>
          definition.kind === Kind.OPERATION_DEFINITION &&
          definition.operation === kind &&
          definition.name
            ? [definition.name.value]
            : [],
        ),
      ),
    ),
  ].sort();

/** The near-operation-file output beside `location`, relative to `outDir`. */
const generatedModule = (location, outDir) => {
  const specifier = path
    .relative(outDir, path.resolve(location))
    .split(path.sep)
    .join('/')
    .replace(/\.graphql$/, '.generated');
  return specifier.startsWith('.') ? specifier : `./${specifier}`;
};

module.exports = {
  plugin(schema, documents, config, info) {
    const outDir = path.dirname(path.resolve(info.outputFile));
    const sorted = [...documents].sort((a, b) =>
      a.location.localeCompare(b.location),
    );
    // An operation may sit byte-identical in two files; the first one wins.
    const moduleOf = new Map();
    for (const { location, document } of sorted) {
      for (const definition of document.definitions) {
        if (
          definition.kind === Kind.OPERATION_DEFINITION &&
          definition.operation === 'mutation' &&
          definition.name &&
          !moduleOf.has(definition.name.value)
        ) {
          moduleOf.set(
            definition.name.value,
            generatedModule(location, outDir),
          );
        }
      }
    }

    const names = [...moduleOf.keys()].sort();
    const exportsOf = new Map();
    for (const name of names) {
      const module = moduleOf.get(name);
      exportsOf.set(module, [
        ...(exportsOf.get(module) ?? []),
        `${name}Document`,
      ]);
    }
    const imports = [...exportsOf.keys()]
      .sort()
      .map(
        module =>
          `import { ${exportsOf.get(module).join(', ')} } from '${module}';`,
      );

    const classes = offlineClasses(config.offlineClasses ?? OFFLINE_CLASSES);
    const classed = Object.keys(classes).sort();
    const queries = operationNames(sorted, 'query');

    return [
      "import type { DocumentNode } from 'graphql';",
      "import type { AppliedPayload } from '#apollo/utils/mutationPayload';",
      "import type { Holds } from '#replica/rowTables';",
      "import type { Mutation } from './schemaTypes';",
      ...imports,
      '',
      '/** Every mutation this build declares, by operation name. */',
      'export const MUTATION_DOCUMENTS: Readonly<Record<string, () => DocumentNode>> = {',
      ...names.map(name => `  ${name}: () => ${name}Document,`),
      '};',
      '',
      "/** The payload fields a batch answers its elements' `BatchElementOutcome`s in. */",
      `export const ELEMENT_RESULT_FIELDS: readonly string[] = ${JSON.stringify(
        elementResultFields(schema),
      )};`,
      '',
      "/** Each Mutation field's offline class, as the installed API schema states it. */",
      'export type OfflineClassOf = {',
      ...classed.map(field => `  ${field}: '${classes[field]}';`),
      '};',
      '',
      '/** The Mutation fields the API lets a client queue. */',
      'export type QueueableMutationField = {',
      "  [F in keyof OfflineClassOf]: OfflineClassOf[F] extends 'SAFE' | 'REVIEW' ? F : never;",
      '}[keyof OfflineClassOf];',
      '',
      '// Compiles only while the API classes every Mutation field of the schema codegen reads.',
      'type EveryMutationClassed = Holds<',
      "  [Exclude<keyof Mutation, '__typename'>] extends [keyof OfflineClassOf] ? true : false",
      '>;',
      '',
      '// Compiles only while each Mutation result union has one payload member, the',
      '// one `appliedPayload` returns; a field with two or none is named in the error.',
      'type IsOne<T, U = T> = [T] extends [never] ? false : T extends unknown ? ([U] extends [T] ? true : false) : never;',
      'type NotOnePayload = {',
      "  [F in Exclude<keyof Mutation, '__typename'>]: IsOne<AppliedPayload<Pick<Mutation, F>>> extends true ? never : F;",
      "}[Exclude<keyof Mutation, '__typename'>];",
      'type OnePayloadEach = Holds<[NotOnePayload] extends [never] ? true : NotOnePayload>;',
      '',
      '/** Every query this build declares, by operation name. */',
      queries.length > 0
        ? `export type QueryName =\n${queries
            .map(name => `  | '${name}'`)
            .join('\n')};`
        : 'export type QueryName = never;',
      '',
    ].join('\n');
  },
};
