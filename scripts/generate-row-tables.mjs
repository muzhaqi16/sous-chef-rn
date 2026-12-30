#!/usr/bin/env node
/**
 * Writes the tables the row store keeps each scope in, from what its feed's
 * pull documents select on each row type. A leaf field is a column, anything
 * nested a JSON column, and each row's TypeScript shape follows the same
 * selections, so a field reaches the store by being selected. Each table's
 * create defaults come from the same selections (`lib/rowDefaults.mjs`).
 * Also writes each table's columns and nested fields (`tableShapes.generated.ts`),
 * and those of the tables the phone makes under the package's version
 * (`releasedTables/<version>.json`): a test holds every version's against today's.
 * Part of `npm run codegen`.
 *
 * Usage:  node scripts/generate-row-tables.mjs [--check]
 *   --check  fail when a file is stale, and write nothing.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  getNamedType,
  isLeafType,
  isListType,
  isNonNullType,
  isObjectType,
  isUnionType,
  Kind,
} from 'graphql';
import { format } from 'prettier';
import { fromRoot } from './lib/tooling.mjs';
import { loadDocuments, loadSchema } from './lib/graphqlDocuments.mjs';
import { REPLICA_SCOPES } from './lib/replicaScopes.mjs';
import { rowTypeRenderer } from './lib/rowTypes.mjs';
import { renderValue, rowDefaultsRenderer } from './lib/rowDefaults.mjs';

const CHECK = process.argv.includes('--check');

const schema = loadSchema('generate-row-tables');
const { fragments, operations } = loadDocuments();
const { enumsUsed, fieldsOf, fieldType, columnOf } = rowTypeRenderer(
  schema,
  fragments,
);
const { enumValues, defaultsOf, assertDecided } = rowDefaultsRenderer(
  schema,
  fieldsOf,
);

/** Every selection set the operations make on the row type's entries. */
function rowSelections(typeName, operationNames) {
  const found = [];
  const visit = (selectionSet, parentType) => {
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
        visit(selection.selectionSet, named);
      }
    }
  };
  for (const name of operationNames) {
    const operation = operations.find(op => op.name === name);
    if (!operation) throw new Error(`No operation ${name} in the documents`);
    visit(operation.ast.selectionSet, schema.getQueryType());
  }
  if (found.length === 0) {
    throw new Error(`The operations select no ${typeName} rows`);
  }
  return found;
}

/**
 * Every field a nested value selects, as a path below it; `[]` stands for a
 * list's entries.
 */
function nestedPaths(type, selections, prefix = '', into = new Set()) {
  const bare = isNonNullType(type) ? type.ofType : type;
  if (isListType(bare)) {
    return nestedPaths(bare.ofType, selections, `${prefix}[]`, into);
  }
  if (isLeafType(bare)) return into;
  const members = isUnionType(bare) ? bare.getTypes() : [bare];
  for (const member of members) {
    const merged = new Map();
    for (const set of selections) fieldsOf(set, member.name, merged);
    for (const [key, entry] of merged) {
      const path = prefix ? `${prefix}.${key}` : key;
      into.add(path);
      const field = member.getFields()[entry.name];
      nestedPaths(field.type, entry.selections, path, into);
    }
  }
  return into;
}

/** What a table holds, as the release check compares it. */
const shapes = [];

/**
 * The leaf a lifted column copies, and how it is stored: null when any field
 * on its path may be.
 */
function liftedOf(rowType, { name, path }) {
  let type = schema.getType(rowType);
  let field;
  let nullable = false;
  for (const key of path) {
    field = getNamedType(type).getFields()[key];
    if (!field) throw new Error(`${type} has no field ${key} for ${name}`);
    type = field.type;
    nullable = nullable || !isNonNullType(type);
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
  const base =
    leaf.name === 'Boolean' ? 'boolean' : kind === 'text' ? 'string' : 'number';
  return { name, path, kind, ts: nullable ? `${base} | null` : base, nullable };
}

/** Writes, or with `--check` compares, one scope's generated module. */
function generateScope(scope) {
  enumsUsed.clear();
  enumValues.clear();
  const tables = scope.tables.map(spec => {
    const type = schema.getType(spec.typename);
    const merged = new Map();
    for (const set of rowSelections(spec.typename, scope.operations)) {
      fieldsOf(set, spec.typename, merged);
    }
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
    const defaults = spec.serverMade
      ? null
      : defaultsOf(
          spec.typename,
          new Map(keys.map(key => [key, merged.get(key)])),
          spec.records,
        );
    const lifted = spec.lifted.map(entry => liftedOf(spec.typename, entry));
    for (const entry of lifted) {
      if (merged.has(entry.name)) {
        throw new Error(
          `${spec.typename}.${entry.name} is both selected and lifted`,
        );
      }
    }
    // SQLite refuses an index on a missing column only when a device opens the table.
    const columns = new Set([...keys, ...lifted.map(entry => entry.name)]);
    for (const column of spec.indexes.flat()) {
      if (!columns.has(column)) {
        throw new Error(
          `${spec.table} indexes ${column}, which it does not hold`,
        );
      }
    }
    shapes.push({
      table: spec.table,
      phoneMade: defaults !== null,
      columns: fields.map(({ key, kind }) => ({
        name: key,
        kind,
        ...(kind === 'json'
          ? {
              nested: [
                ...nestedPaths(
                  type.getFields()[merged.get(key).name].type,
                  merged.get(key).selections,
                ),
              ].sort(),
            }
          : {}),
      })),
    });
    return { ...spec, fields, lifted, defaults };
  });

  const drizzleKinds = new Set();
  // A column as Drizzle reads it: a boolean from 0 or 1, JSON parsed, a text
  // or JSON column typed by its field.
  const drizzleColumn = (fieldsType, { name, kind, nullable, typed }) => {
    drizzleKinds.add(
      kind === 'boolean' ? 'integer' : kind === 'json' ? 'text' : kind,
    );
    const base =
      kind === 'boolean'
        ? `integer('${name}', { mode: 'boolean' })`
        : kind === 'json'
        ? `text('${name}', { mode: 'json' })`
        : `${kind}('${name}')`;
    if (name === 'id') return `${base}.primaryKey()`;
    const type =
      typed && (kind === 'json' || kind === 'text')
        ? `.$type<NonNullable<${fieldsType}['${name}']>>()`
        : '';
    return `${base}${type}${nullable ? '' : '.notNull()'}`;
  };

  const renderTable = table => {
    const fieldsType = table.rowType.replace(/Row$/, 'Fields');
    if (!table.constant.endsWith('_TABLE')) {
      throw new Error(`${table.constant} does not end in _TABLE`);
    }
    const defaultsConstant = table.constant.replace(/_TABLE$/, '_DEFAULTS');
    const drizzleName = `${table.rowType[0].toLowerCase()}${table.rowType.slice(
      1,
    )}s`;
    const drizzleColumns = [
      ...table.fields.map(field =>
        drizzleColumn(fieldsType, {
          name: field.key,
          kind: field.kind,
          nullable: field.nullable,
          typed: true,
        }),
      ),
      ...table.lifted.map(entry =>
        drizzleColumn(fieldsType, {
          name: entry.name,
          kind: entry.kind,
          nullable: entry.nullable,
        }),
      ),
    ];
    const drizzleKeys = [
      ...table.fields.map(field => field.key),
      ...table.lifted.map(entry => entry.name),
    ];
    const answer = table.fields.map(
      field => `  ${field.key}: ${field.ts.replace(/\n/g, '\n  ')};`,
    );
    const lifted = table.lifted.map(
      entry =>
        `  /** Copied from \`${entry.path.join('.')}\`. */\n  ${entry.name}: ${
          entry.ts
        };`,
    );
    // Every column with its kind and its row type, so a JSON column whose
    // nesting changed moves the shape though its name and SQL type do not.
    const shape = createHash('sha256')
      .update(JSON.stringify([answer, lifted, drizzleColumns]))
      .digest('hex')
      .slice(0, 16);
    // The ones a create names; one deeper in a field only completes a copy.
    const recordKeys = (table.records ?? []).filter(key => !key.includes('.'));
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

${
  table.defaults
    ? `/**
 * What a new \`${table.typename}\` row holds where its create states nothing
 * and the online tier holds nothing: each field's schema resting value, and
 * the neutral record of each field in \`records\`.
 */
export const ${defaultsConstant}: RowDefaults<${fieldsType}${
        recordKeys.length > 0
          ? `, ${recordKeys.map(key => `'${key}'`).join(' | ')}`
          : ''
      }> = {
  fields: ${renderValue(table.defaults.row, '  ')},
  records: ${renderValue(table.defaults.records, '  ')},${
        Object.keys(table.defaults.nested).length > 0
          ? `\n  nested: ${renderValue(table.defaults.nested, '  ')},`
          : ''
      }
};

`
    : ''
}export const ${table.constant}: RowTable<${table.rowType}, ${fieldsType}> = {
  name: '${table.table}',
  typename: '${table.typename}',
  shape: '${shape}',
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
              `    { name: '${entry.name}', kind: '${entry.kind}'${
                entry.nullable ? ', nullable: true' : ''
              }, path: [${entry.path.map(key => `'${key}'`).join(', ')}] },`,
          )
          .join('\n')}\n  `
  }],
  indexes: [${table.indexes
    .map(index => `[${index.map(c => `'${c}'`).join(', ')}]`)
    .join(', ')}],${table.reach || table.feedMade ? '\n  partial: true,' : ''}${
      table.raises
        ? `\n  raises: [${table.raises.map(c => `'${c}'`).join(', ')}],`
        : ''
    }${table.defaults ? `\n  defaults: ${defaultsConstant},` : ''}
};

/** \`${table.constant}\` for typed queries through \`rowDb\`. */
export const ${drizzleName} = sqliteTable('${table.table}', {
${drizzleKeys
  .map((key, index) => `  ${key}: ${drizzleColumns[index]},`)
  .join('\n')}
});

// Compiles only while the query table selects exactly the row type.
type ${table.rowType}Selected = Holds<
  RowsMatch<typeof ${drizzleName}.$inferSelect, ${table.rowType}>
>;
`;
  };

  const body = tables.map(renderTable).join('\n');

  const typeOnly = [...enumsUsed].filter(name => !enumValues.has(name));
  const next = `// AUTO-GENERATED by scripts/generate-row-tables.mjs — DO NOT EDIT.
${
  enumValues.size > 0
    ? `import {\n${[...enumValues]
        .sort()
        .map(name => `  ${name},`)
        .join('\n')}\n} from '#graphql/generated/schemaTypes';\n`
    : ''
}${
    typeOnly.length > 0
      ? `import type {\n${typeOnly
          .sort()
          .map(name => `  ${name},`)
          .join('\n')}\n} from '#graphql/generated/schemaTypes';\n`
      : ''
  }import { ${[...drizzleKinds]
    .sort()
    .join(', ')}, sqliteTable } from 'drizzle-orm/sqlite-core';
${
  tables.some(table => table.defaults)
    ? `import ${
        tables.some(table => table.defaults && 'version' in table.defaults.row)
          ? '{ NEW_ROW_VERSION, type RowDefaults }'
          : 'type { RowDefaults }'
      } from '#replica/rowDefaults';\n`
    : ''
}import type { Holds, RowsMatch, RowTable } from '#replica/rowTables';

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
    // A scope's folder can hold only generated files, absent from a checkout.
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, next);
    console.log(`✓ wrote ${tables.length} ${scope.name} row tables`);
  } else {
    console.log(`✓ ${tables.length} ${scope.name} row tables already current`);
  }
  return true;
}

/** Writes, or with `--check` compares, a file `next` should hold. */
function settle(path, next, label) {
  const out = fromRoot(...path);
  const current = existsSync(out) ? readFileSync(out, 'utf8') : null;
  if (CHECK) {
    if (current === next) return true;
    console.error(`✗ ${path.at(-1)} is out of date: run ${label}`);
    return false;
  }
  if (current !== next) {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, next);
  }
  console.log(
    `✓ ${path.at(-1)} ${current === next ? 'already current' : 'written'}`,
  );
  return true;
}

const fresh = REPLICA_SCOPES.map(scope => generateScope(scope));
assertDecided();
shapes.sort((a, b) => a.table.localeCompare(b.table));
fresh.push(
  settle(
    ['src', 'replica', 'tableShapes.generated.ts'],
    `// AUTO-GENERATED by scripts/generate-row-tables.mjs — DO NOT EDIT.
/** A column as the release check compares it; \`nested\` lists a JSON column's fields, \`[]\` standing for a list's entries. */
export interface ShapedColumn {
  name: string;
  kind: string;
  nested?: readonly string[];
}

/** A table as the release check compares it; \`phoneMade\` where the phone makes its rows. */
export interface TableShape {
  table: string;
  phoneMade: boolean;
  columns: readonly ShapedColumn[];
}

/** Every table whose rows the phone makes: an upload sends each, or says why not. */
export type PhoneMadeTable =
${shapes
  .filter(shape => shape.phoneMade)
  .map(shape => `  | '${shape.table}'`)
  .join('\n')};

/** Every table the replica holds, as this build's documents select it. */
export const TABLE_SHAPES: readonly TableShape[] = ${JSON.stringify(
      shapes,
      null,
      2,
    )};
`,
    'npm run codegen',
  ),
);
const { version } = JSON.parse(readFileSync(fromRoot('package.json'), 'utf8'));
const made = shapes
  .filter(shape => shape.phoneMade)
  .map(({ table, columns }) => ({ table, columns }));
fresh.push(
  settle(
    ['src', 'replica', 'releasedTables', `${version}.json`],
    await format(JSON.stringify(made), { parser: 'json' }),
    'npm run codegen',
  ),
);
if (fresh.includes(false)) process.exit(1);
