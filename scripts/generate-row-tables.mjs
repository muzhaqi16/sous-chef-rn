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
import { createHash } from 'node:crypto';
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

const CHECK = process.argv.includes('--check');
const OUT = fromRoot(
  'src',
  'features',
  'shoppingList',
  'offline',
  'listRows.generated.ts',
);

/** The documents whose rows the store holds: a pull and a snapshot. */
const OPERATIONS = ['ListFeedChanges', 'ListFeedSnapshot'];

/**
 * One table per row type. `lifted` copies a nested leaf into a column a query
 * filters or sorts on; `indexes` serve the list's own reads.
 */
const TABLES = [
  {
    table: 'shopping_list',
    typename: 'ShoppingList',
    constant: 'SHOPPING_LIST_TABLE',
    rowType: 'ShoppingListRow',
    lifted: [],
    indexes: [],
  },
  {
    table: 'shopping_list_item',
    typename: 'ShoppingListItem',
    constant: 'SHOPPING_LIST_ITEM_TABLE',
    rowType: 'ShoppingListItemRow',
    lifted: [
      { name: 'listId', path: ['shoppingList', 'id'] },
      { name: 'isPurchased', path: ['purchaseInfo', 'isPurchased'] },
    ],
    indexes: [['listId', 'isPurchased', 'sortOrder']],
  },
  {
    table: 'shopping_list_collaborator',
    typename: 'ShoppingListCollaborator',
    constant: 'SHOPPING_LIST_COLLABORATOR_TABLE',
    rowType: 'ShoppingListCollaboratorRow',
    lifted: [{ name: 'listId', path: ['shoppingList', 'id'] }],
    indexes: [['listId']],
  },
];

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
const enumsUsed = new Set();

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

/** Every selection set the operations make on the row type's entries. */
function rowSelections(typeName) {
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
  for (const name of OPERATIONS) {
    const operation = operations.find(op => op.name === name);
    if (!operation) throw new Error(`No operation ${name} in the documents`);
    visit(operation.ast.selectionSet, schema.getQueryType());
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

/** How a column stores its field, and how its decoder reads it back. */
function columnOf(parent, key, entry) {
  const { type } = parent.getFields()[entry.name];
  const nullable = !isNonNullType(type);
  const bare = isNonNullType(type) ? type.ofType : type;
  if (isListType(bare) || !isLeafType(bare)) {
    return { kind: 'json', reader: `jsonOf<${'ROW'}['${key}']>` };
  }
  const maybe = nullable ? 'maybe' : '';
  if (isEnumType(bare)) {
    enumsUsed.add(bare.name);
    return {
      kind: 'text',
      reader: nullable ? `maybeEnumOf<${bare.name}>` : `enumOf<${bare.name}>`,
    };
  }
  switch (bare.name) {
    case 'Int':
      return {
        kind: 'integer',
        reader: `${maybe ? 'maybeNumberOf' : 'numberOf'}`,
      };
    case 'Float':
      return {
        kind: 'real',
        reader: `${maybe ? 'maybeNumberOf' : 'numberOf'}`,
      };
    case 'Boolean':
      return {
        kind: 'boolean',
        reader: `${maybe ? 'maybeBooleanOf' : 'booleanOf'}`,
      };
    default:
      if (SCALARS[bare.name] === 'string' || bare.name === 'ID') {
        return { kind: 'text', reader: `${maybe ? 'maybeTextOf' : 'textOf'}` };
      }
      return { kind: 'json', reader: `jsonOf<${'ROW'}['${key}']>` };
  }
}

/** The leaf a lifted column copies, and how it is read back. */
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
  const reader =
    kind === 'boolean' ? 'booleanOf' : kind === 'text' ? 'textOf' : 'numberOf';
  return { name, path, kind, ts, reader };
}

const tables = TABLES.map(spec => {
  const type = schema.getType(spec.typename);
  const merged = new Map();
  for (const set of rowSelections(spec.typename)) {
    fieldsOf(set, spec.typename, merged);
  }
  if (!merged.has('id')) throw new Error(`${spec.typename} rows select no id`);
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
  const rowFields = [
    ...table.fields.map(
      field => `  ${field.key}: ${field.ts.replace(/\n/g, '\n  ')};`,
    ),
    ...table.lifted.map(
      entry =>
        `  /** Copied from \`${entry.path.join('.')}\`. */\n  ${entry.name}: ${
          entry.ts
        };`,
    ),
  ];
  const decoders = [
    ...table.fields.map(
      field =>
        `    ${field.key}: ${field.reader.replace('ROW', table.rowType)}(row.${
          field.key
        }),`,
    ),
    ...table.lifted.map(
      entry => `    ${entry.name}: ${entry.reader}(row.${entry.name}),`,
    ),
  ];
  return `/** A \`${table.typename}\` row as the list feed answers it. */
export interface ${table.rowType} {
${rowFields.join('\n')}
}

export const ${table.constant}: RowTable<${table.rowType}> = {
  name: '${table.table}',
  typename: '${table.typename}',
  columns: [
${table.fields
  .map(field => `    { name: '${field.key}', kind: '${field.kind}' },`)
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
  decode: row => ({
${decoders.join('\n')}
  }),
};
`;
};

const body = tables.map(renderTable).join('\n');
const readers = [
  'booleanOf',
  'enumOf',
  'jsonOf',
  'maybeBooleanOf',
  'maybeEnumOf',
  'maybeNumberOf',
  'maybeTextOf',
  'numberOf',
  'textOf',
].filter(reader => new RegExp(`\\b${reader}\\b`).test(body));
const version =
  createHash('sha256').update(body).digest().readUInt32BE(0) & 0x7fffffff;

const next = `// Generated by scripts/generate-row-tables.mjs. Do not edit.
${
  enumsUsed.size > 0
    ? `import type {\n${[...enumsUsed]
        .sort()
        .map(name => `  ${name},`)
        .join('\n')}\n} from '#graphql/generated/schemaTypes';\n`
    : ''
}import {
${readers.map(reader => `  ${reader},`).join('\n')}
  type RowTable,
} from '#apollo/rowStore/rowTables';

/** Moves whenever a table below changes; the store's \`user_version\`. */
export const LIST_ROWS_VERSION = ${version};

${body}
/** Every table the list store holds, in the order they are made. */
export const LIST_ROW_TABLES = [
${tables.map(table => `  ${table.constant},`).join('\n')}
] as const;
`;

const current = existsSync(OUT) ? readFileSync(OUT, 'utf8') : null;
if (CHECK) {
  if (current !== next) {
    console.error(
      '✗ listRows.generated.ts is out of date: run npm run codegen',
    );
    process.exit(1);
  }
  console.log(`✓ ${tables.length} list row tables up to date`);
} else if (current !== next) {
  writeFileSync(OUT, next);
  console.log(`✓ wrote ${tables.length} list row tables`);
} else {
  console.log(`✓ ${tables.length} list row tables already current`);
}
