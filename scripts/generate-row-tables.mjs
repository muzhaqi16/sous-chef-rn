#!/usr/bin/env node
/**
 * Writes the tables the row store keeps shopping lists in, from what the list
 * feed's pull documents select on each row type. A leaf field is a column,
 * anything nested a JSON column, and each row's TypeScript shape follows the
 * same selections, so a field reaches the store by being selected. Part of
 * `npm run codegen`.
 *
 * Usage:  node scripts/generate-row-tables.mjs [--check]
 *   --check  fail when the file is stale, and write nothing.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  getNamedType,
  isEnumType,
  isInterfaceType,
  isLeafType,
  isListType,
  isNonNullType,
  isObjectType,
  isUnionType,
  Kind,
} from 'graphql';
import { fromRoot } from './lib/tooling.mjs';
import { loadDocuments, loadSchema } from './lib/graphqlDocuments.mjs';
import { REPLICA_SCOPES } from './lib/replicaScopes.mjs';

const CHECK = process.argv.includes('--check');
/** Codegen's scalar map, output side (`codegen.ts`). */
const SCALARS = {
  ID: 'string',
  String: 'string',
  Int: 'number',
  Float: 'number',
  Boolean: 'boolean',
  DateTime: 'string',
  Date: 'string',
  LocalDate: 'string',
  EmailAddress: 'string',
  URL: 'string',
  TimeZone: 'string',
  CountryCode: 'string',
  CurrencyCode: 'string',
  JSON: 'JsonValue',
  BigInt: 'string',
  IPv4: 'IPv4',
  FlexibleQuantity: 'string',
};

const schema = loadSchema('generate-row-tables');
const { fragments, operations } = loadDocuments();
/** The enums the scope being generated names, for its imports. */
let enumsUsed = new Set();

/** Whether a selection under `condition` applies to `typeName`. */
function appliesTo(condition, typeName) {
  if (!condition) return true;
  if (condition === typeName) return true;
  const type = schema.getType(condition);
  if (isUnionType(type)) return type.getTypes().some(t => t.name === typeName);
  if (isInterfaceType(type)) {
    return schema.getPossibleTypes(type).some(t => t.name === typeName);
  }
  return false;
}

/** The fields a selection set asks of `typeName`, by response key, merged. */
function fieldsOf(selectionSet, typeName, into = new Map()) {
  for (const selection of selectionSet?.selections ?? []) {
    if (selection.kind === Kind.FIELD) {
      if (selection.name.value === '__typename') continue;
      const key = selection.alias?.value ?? selection.name.value;
      const held = into.get(key) ?? {
        name: selection.name.value,
        selections: [],
      };
      if (selection.selectionSet) held.selections.push(selection.selectionSet);
      into.set(key, held);
    } else if (selection.kind === Kind.INLINE_FRAGMENT) {
      if (appliesTo(selection.typeCondition?.name.value, typeName)) {
        fieldsOf(selection.selectionSet, typeName, into);
      }
    } else if (selection.kind === Kind.FRAGMENT_SPREAD) {
      const fragment = fragments.get(selection.name.value);
      if (!fragment) {
        throw new Error(`No fragment ${selection.name.value} in the documents`);
      }
      if (appliesTo(fragment.typeCondition.name.value, typeName)) {
        fieldsOf(fragment.selectionSet, typeName, into);
      }
    }
  }
  return into;
}

/**
 * Every selection set the operations make on the row type's entries: the
 * feed's row unions, and in a summary (a read of what the feed leaves out) the
 * row type itself wherever it is selected.
 */
function rowSelections(typeName, operationNames, summaryNames = []) {
  const found = [];
  const visit = (selectionSet, parentType, summary) => {
    for (const selection of selectionSet?.selections ?? []) {
      if (selection.kind !== Kind.FIELD || !selection.selectionSet) continue;
      const field = parentType.getFields()[selection.name.value];
      if (!field) continue;
      const named = getNamedType(field.type);
      if (
        isUnionType(named) &&
        named.getTypes().some(t => t.name === typeName)
      ) {
        found.push(selection.selectionSet);
      } else if (isObjectType(named)) {
        if (summary && named.name === typeName) {
          found.push(selection.selectionSet);
        }
        visit(selection.selectionSet, named, summary);
      }
    }
  };
  for (const name of [...operationNames, ...summaryNames]) {
    const operation = operations.find(op => op.name === name);
    if (!operation) throw new Error(`No operation ${name} in the documents`);
    visit(
      operation.ast.selectionSet,
      schema.getQueryType(),
      summaryNames.includes(name),
    );
  }
  if (found.length === 0) {
    throw new Error(`The operations select no ${typeName} rows`);
  }
  return found;
}

function leafType(named) {
  if (isEnumType(named)) {
    enumsUsed.add(named.name);
    return named.name;
  }
  const mapped = SCALARS[named.name];
  if (!mapped) throw new Error(`No TypeScript type for scalar ${named.name}`);
  return mapped;
}

/** The TypeScript type a field's selection answers with. */
function tsTypeOf(type, selections) {
  if (isNonNullType(type)) return tsTypeOf(type.ofType, selections).base;
  const inner = (() => {
    if (isListType(type)) {
      const item = isNonNullType(type.ofType)
        ? tsTypeOf(type.ofType.ofType, selections).base
        : `${tsTypeOf(type.ofType, selections).base} | null`;
      return `Array<${item}>`;
    }
    if (isLeafType(type)) return leafType(type);
    if (isUnionType(type)) {
      throw new Error(`A row field selects the union ${type.name}`);
    }
    const merged = new Map();
    for (const set of selections) fieldsOf(set, type.name, merged);
    return objectType(type, merged, '  ');
  })();
  return { base: inner, nullable: `${inner} | null` };
}

function fieldType(parent, key, { name, selections }) {
  const field = parent.getFields()[name];
  if (!field) throw new Error(`${parent.name} has no field ${name}`);
  const { type } = field;
  if (isNonNullType(type)) return tsTypeOf(type.ofType, selections).base;
  return `${tsTypeOf(type, selections).base} | null`;
}

/** An object's TypeScript shape, named by \`__typename\` as codegen's types are. */
function objectType(type, merged, indent) {
  const typename = isInterfaceType(type)
    ? schema
        .getPossibleTypes(type)
        .map(possible => `'${possible.name}'`)
        .join(' | ')
    : `'${type.name}'`;
  const lines = [
    `${indent}  __typename: ${typename};`,
    ...[...merged]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => {
        const rendered = fieldType(type, key, entry).replace(
          /\n/g,
          `\n${indent}`,
        );
        return `${indent}  ${key}: ${rendered};`;
      }),
  ];
  return `{\n${lines.join('\n')}\n${indent}}`;
}

/** How a column stores its field, and whether it may hold null. */
function columnOf(parent, key, entry) {
  const { type } = parent.getFields()[entry.name];
  const nullable = !isNonNullType(type);
  const bare = isNonNullType(type) ? type.ofType : type;
  if (isListType(bare) || !isLeafType(bare)) return { kind: 'json', nullable };
  if (isEnumType(bare)) {
    enumsUsed.add(bare.name);
    return { kind: 'text', nullable };
  }
  switch (bare.name) {
    case 'Int':
      return { kind: 'integer', nullable };
    case 'Float':
      return { kind: 'real', nullable };
    case 'Boolean':
      return { kind: 'boolean', nullable };
    default:
      return SCALARS[bare.name] === 'string' || bare.name === 'ID'
        ? { kind: 'text', nullable }
        : { kind: 'json', nullable };
  }
}

/** The leaf a lifted column copies, and how it is stored. */
function liftedOf(rowType, { name, path }) {
  let type = schema.getType(rowType);
  let field;
  for (const key of path) {
    field = getNamedType(type).getFields()[key];
    if (!field) throw new Error(`${type} has no field ${key} for ${name}`);
    type = field.type;
  }
  const leaf = getNamedType(type);
  const kind =
    leaf.name === 'Boolean'
      ? 'boolean'
      : leaf.name === 'Int'
      ? 'integer'
      : leaf.name === 'Float'
      ? 'real'
      : 'text';
  const ts =
    leaf.name === 'Boolean' ? 'boolean' : kind === 'text' ? 'string' : 'number';
  return { name, path, kind, ts };
}

/** Writes, or with `--check` compares, one scope's generated module. */
function generateScope(scope) {
  enumsUsed = new Set();
  const tables = scope.tables.map(spec => {
    const type = schema.getType(spec.typename);
    const merged = new Map();
    for (const set of rowSelections(
      spec.typename,
      scope.operations,
      scope.summaries,
    )) {
      fieldsOf(set, spec.typename, merged);
    }
    // A summary's connections are other rows, never a column of this one.
    for (const key of spec.omit ?? []) merged.delete(key);
    if (!merged.has('id'))
      throw new Error(`${spec.typename} rows select no id`);
    const keys = [...merged.keys()].sort((a, b) =>
      a === 'id' ? -1 : b === 'id' ? 1 : a.localeCompare(b),
    );
    const fields = keys.map(key => ({
      key,
      ts: fieldType(type, key, merged.get(key)),
      ...columnOf(type, key, merged.get(key)),
    }));
    const lifted = spec.lifted.map(entry => liftedOf(spec.typename, entry));
    for (const entry of lifted) {
      if (merged.has(entry.name)) {
        throw new Error(
          `${spec.typename}.${entry.name} is both selected and lifted`,
        );
      }
    }
    return { ...spec, fields, lifted };
  });

  const renderTable = table => {
    const fieldsType = table.rowType.replace(/Row$/, 'Fields');
    const answer = table.fields.map(
      field => `  ${field.key}: ${field.ts.replace(/\n/g, '\n  ')};`,
    );
    const lifted = table.lifted.map(
      entry =>
        `  /** Copied from \`${entry.path.join('.')}\`. */\n  ${entry.name}: ${
          entry.ts
        };`,
    );
    return `/** A \`${table.typename}\` row as the ${
      scope.name
    } feed answers it, and as a write puts it. */
export interface ${fieldsType} {
${answer.join('\n')}
}

/** A \`${table.typename}\` row as the store reads it back. */
${
  lifted.length === 0
    ? `export type ${table.rowType} = ${fieldsType};`
    : `export interface ${table.rowType} extends ${fieldsType} {\n${lifted.join(
        '\n',
      )}\n}`
}

export const ${table.constant}: RowTable<${table.rowType}, ${fieldsType}> = {
  name: '${table.table}',
  typename: '${table.typename}',
  columns: [
${table.fields
  .map(
    field =>
      `    { name: '${field.key}', kind: '${field.kind}'${
        field.nullable ? ', nullable: true' : ''
      } },`,
  )
  .join('\n')}
  ],
  lifted: [${
    table.lifted.length === 0
      ? ''
      : `\n${table.lifted
          .map(
            entry =>
              `    { name: '${entry.name}', kind: '${
                entry.kind
              }', path: [${entry.path.map(key => `'${key}'`).join(', ')}] },`,
          )
          .join('\n')}\n  `
  }],
  indexes: [${table.indexes
    .map(index => `[${index.map(c => `'${c}'`).join(', ')}]`)
    .join(', ')}],
};
`;
  };

  const body = tables.map(renderTable).join('\n');

  const next = `// Generated by scripts/generate-row-tables.mjs. Do not edit.
${
  enumsUsed.size > 0
    ? `import type {\n${[...enumsUsed]
        .sort()
        .map(name => `  ${name},`)
        .join('\n')}\n} from '#graphql/generated/schemaTypes';\n`
    : ''
}import type { RowTable } from '#replica/rowTables';

${body}
/** Every table the ${scope.name} store holds, in the order they are made. */
export const ${scope.tablesConstant} = [
${tables.map(table => `  ${table.constant},`).join('\n')}
] as const;
`;

  const out = fromRoot(...scope.out);
  const current = existsSync(out) ? readFileSync(out, 'utf8') : null;
  const file = scope.out.at(-1);
  if (CHECK) {
    if (current !== next) {
      console.error(`✗ ${file} is out of date: run npm run codegen`);
      return false;
    }
    console.log(`✓ ${tables.length} ${scope.name} row tables up to date`);
  } else if (current !== next) {
    writeFileSync(out, next);
    console.log(`✓ wrote ${tables.length} ${scope.name} row tables`);
  } else {
    console.log(`✓ ${tables.length} ${scope.name} row tables already current`);
  }
  return true;
}

const fresh = REPLICA_SCOPES.map(scope => generateScope(scope));
if (fresh.includes(false)) process.exit(1);
