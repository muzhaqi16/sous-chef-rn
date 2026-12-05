/**
 * `<Type>Readers`: the union of what the app's queries, and the fragments it
 * reads from the replica's rows (`documents.rowReads`), read on an entity, for
 * a mutation that changes one to spread (Relay's rule) and a feed to select. Spreads are flattened so
 * no consumer fragment's connections come along; connections and views are
 * excluded, conflicting arguments aliased (by the alias every document gives
 * the field, where they agree), and a variable argument renamed to
 * the argument's own name for the spreading operation to declare. A `SHARED`
 * value type is selected once, as the union every readers file reads on it.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  getNamedType,
  isAbstractType,
  isObjectType,
  isUnionType,
  Kind,
  print,
} from 'graphql';
import { filesUnder, fromRoot } from './tooling.mjs';
import { isEntity, isOwnedElsewhere } from './graphqlDocuments.mjs';

/** Where a documents tree keeps its generated readers. */
export const readersDirOf = root => join(root, 'graphql', 'readers');
export const READERS_DIR = readersDirOf(fromRoot('src'));
const SUFFIX = 'Readers';
// Types a mutation returns in many places. The server's parser counts every
// inline copy against its token cap, so each is selected by one fragment. That
// fragment is the union of every place's selection, so a type joins only while
// its places select the same fields, or every place fetches the extra ones.
const SHARED = new Set(['ItemPhoto', 'Measure', 'ShownNutrition']);
// A feed's rows share one union, where two members cannot select a field of one
// name under different types (`ShoppingList.status`, a collaborator's), so the
// same selection is emitted with the field aliased. Apollo stores it by name.
const FEED_ROW_SUFFIX = 'FeedRow';
const FEED_ROW_ALIASES = new Map([
  ['ShoppingListCollaborator', { status: 'collaboratorStatus' }],
]);
// Derived from what queries read, so a query spreading one adds nothing, and
// following it would keep a field alive after its last reader left.
const isDerivedFragment = name =>
  name.endsWith(SUFFIX) || name.endsWith(FEED_ROW_SUFFIX);

const readersFile = (type, dir, suffix = SUFFIX) =>
  join(dir, `${type[0].toLowerCase()}${type.slice(1)}${suffix}.graphql`);

// A selection tree: Map<type condition, Map<key, { name, args, sub, names }>>,
// where the key is the field name plus its printed arguments and `names` the
// response names documents give it.
const newTree = () => new Map();

function normalizeArguments(field, args, where) {
  return (args ?? [])
    .map(arg => {
      if (arg.value.kind === Kind.VARIABLE) {
        return {
          ...arg,
          value: { kind: Kind.VARIABLE, name: arg.name },
        };
      }
      if (JSON.stringify(arg.value).includes('"Variable"')) {
        throw new Error(
          `${where}: ${field.name}(${arg.name.value}:) nests a variable inside ` +
            'a value; a readers fragment cannot carry it',
        );
      }
      return arg;
    })
    .sort((a, b) => a.name.value.localeCompare(b.name.value));
}

function addSelections(
  schema,
  tree,
  parentType,
  selectionSet,
  fragments,
  seen,
) {
  for (const selection of selectionSet.selections) {
    if (selection.kind === Kind.FRAGMENT_SPREAD) {
      const name = selection.name.value;
      const fragment = fragments.get(name);
      if (!fragment || seen.has(name)) continue;
      addSelections(
        schema,
        tree,
        schema.getType(fragment.typeCondition.name.value),
        fragment.selectionSet,
        fragments,
        new Set(seen).add(name),
      );
      continue;
    }
    if (selection.kind === Kind.INLINE_FRAGMENT) {
      const condition = selection.typeCondition
        ? schema.getType(selection.typeCondition.name.value)
        : parentType;
      addSelections(
        schema,
        tree,
        condition,
        selection.selectionSet,
        fragments,
        seen,
      );
      continue;
    }
    const name = selection.name.value;
    if (name === '__typename') continue;
    const field = parentType.getFields()[name];
    if (!field || isOwnedElsewhere(parentType, field)) continue;
    const args = normalizeArguments(
      field,
      selection.arguments,
      parentType.name,
    );
    const key = `${name}(${args.map(print).join(', ')})`;
    const group = tree.get(parentType.name) ?? new Map();
    tree.set(parentType.name, group);
    const entry = group.get(key) ?? { name, args, sub: null, names: new Set() };
    entry.names.add(selection.alias?.value ?? name);
    group.set(key, entry);
    if (selection.selectionSet) {
      entry.sub ??= newTree();
      addSelections(
        schema,
        entry.sub,
        getNamedType(field.type),
        selection.selectionSet,
        fragments,
        seen,
      );
    }
  }
}

function mergeTree(into, from) {
  for (const [condition, group] of from) {
    const target = into.get(condition) ?? new Map();
    into.set(condition, target);
    for (const [key, entry] of group) {
      const existing = target.get(key);
      if (!existing) {
        target.set(key, {
          ...entry,
          names: new Set(entry.names),
          sub: entry.sub && mergeTree(newTree(), entry.sub),
        });
      } else {
        for (const name of entry.names) existing.names.add(name);
        if (entry.sub) {
          existing.sub = mergeTree(existing.sub ?? newTree(), entry.sub);
        }
      }
    }
  }
  return into;
}

const isEntityUnion = type =>
  isUnionType(type) && type.getTypes().some(isEntity);

/** Per entity type, the union of what every query reads on it. */
export function computeReaders(schema, documents) {
  const { operations } = documents;
  const fragments = new Map(
    [...documents.fragments].filter(([name]) => !isDerivedFragment(name)),
  );
  const readers = new Map();
  const record = (type, tree) =>
    readers.set(type, mergeTree(readers.get(type) ?? newTree(), tree));

  const walk = (parentType, selectionSet, seen) => {
    for (const selection of selectionSet.selections) {
      if (selection.kind === Kind.FRAGMENT_SPREAD) {
        const name = selection.name.value;
        const fragment = fragments.get(name);
        if (!fragment || seen.has(name)) continue;
        walk(
          schema.getType(fragment.typeCondition.name.value),
          fragment.selectionSet,
          new Set(seen).add(name),
        );
        continue;
      }
      if (selection.kind === Kind.INLINE_FRAGMENT) {
        const condition = selection.typeCondition
          ? schema.getType(selection.typeCondition.name.value)
          : parentType;
        walk(condition, selection.selectionSet, seen);
        continue;
      }
      if (!selection.selectionSet) continue;
      const field = parentType.getFields()[selection.name.value];
      if (!field) continue;
      const type = getNamedType(field.type);
      // A connection or view is not owed, but the entities inside it are read.
      // A union is no entity, but what is read on its member entities is.
      if (
        (isEntity(type) || isEntityUnion(type)) &&
        !isOwnedElsewhere(parentType, field)
      ) {
        const occurrence = newTree();
        addSelections(
          schema,
          occurrence,
          type,
          selection.selectionSet,
          fragments,
          seen,
        );
        if (isEntity(type)) record(type.name, occurrence);
        // Reached through an interface or union: each concrete entity type
        // also owes what was read on it and on the abstract type.
        if (isAbstractType(type)) {
          for (const [condition, group] of occurrence) {
            const concrete = schema.getType(condition);
            if (
              condition === type.name ||
              !isObjectType(concrete) ||
              !isEntity(concrete)
            )
              continue;
            const own = new Map([[condition, group]]);
            const shared = occurrence.get(type.name);
            if (shared) own.set(condition, new Map([...shared, ...group]));
            record(condition, own);
          }
        }
      }
      walk(type, selection.selectionSet, seen);
    }
  };

  for (const operation of operations) {
    if (operation.kind !== 'query') continue;
    walk(schema.getQueryType(), operation.ast.selectionSet, new Set());
  }
  for (const name of documents.rowReads ?? []) {
    const fragment = fragments.get(name);
    if (!fragment) throw new Error(`A row is read by ${name}, no fragment`);
    const type = schema.getType(fragment.typeCondition.name.value);
    const seen = new Set([name]);
    const occurrence = newTree();
    addSelections(
      schema,
      occurrence,
      type,
      fragment.selectionSet,
      fragments,
      seen,
    );
    record(type.name, occurrence);
    walk(type, fragment.selectionSet, seen);
  }
  return readers;
}

/** The entity types some document spreads `...<Type>Readers` on. */
/** Each type a document spreads readers of, with the suffixes it spreads. */
export function readersDemand(schema, { fragments, operations }) {
  const demanded = new Map();
  const scan = node => {
    if (!node || typeof node !== 'object') return;
    const suffix =
      node.kind === Kind.FRAGMENT_SPREAD &&
      [SUFFIX, FEED_ROW_SUFFIX].find(end => node.name.value.endsWith(end));
    if (suffix) {
      const type = node.name.value.slice(0, -suffix.length);
      if (!isEntity(schema.getType(type))) {
        throw new Error(`...${node.name.value} names no entity type '${type}'`);
      }
      demanded.set(type, new Set([...(demanded.get(type) ?? []), suffix]));
      return;
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === 'loc') continue;
      if (Array.isArray(value)) value.forEach(scan);
      else if (value && typeof value === 'object') scan(value);
    }
  };
  for (const operation of operations) scan(operation.ast);
  for (const [name, fragment] of fragments) {
    if (!isDerivedFragment(name)) scan(fragment);
  }
  return demanded;
}

function toSelectionSet(schema, tree, type, variables) {
  const selections = [];
  const conditions = [...tree.keys()].sort((a, b) =>
    a === type.name ? -1 : b === type.name ? 1 : a.localeCompare(b),
  );
  for (const condition of conditions) {
    const conditionType = schema.getType(condition);
    const entries = [...tree.get(condition).entries()].sort(([a], [b]) =>
      a.localeCompare(b),
    );
    const taken = new Map();
    const used = new Set();
    const fields = entries.map(([, entry]) => {
      const field = conditionType.getFields()[entry.name];
      for (const arg of entry.args) {
        if (arg.value.kind !== Kind.VARIABLE) continue;
        const declared = String(
          field.args.find(a => a.name === arg.name.value).type,
        );
        const previous = variables.get(arg.name.value);
        if (previous && previous !== declared) {
          throw new Error(
            `$${arg.name.value} is needed as both ${previous} and ${declared}`,
          );
        }
        variables.set(arg.name.value, declared);
      }
      const seenCount = (taken.get(entry.name) ?? 0) + 1;
      taken.set(entry.name, seenCount);
      // The readers type then reads as every document's does.
      const [agreed] = entry.names.size === 1 ? entry.names : [];
      const responseName =
        agreed !== undefined && !used.has(agreed)
          ? agreed
          : seenCount > 1
          ? `${entry.name}_${seenCount}`
          : entry.name;
      used.add(responseName);
      return {
        kind: Kind.FIELD,
        alias:
          responseName === entry.name
            ? undefined
            : { kind: Kind.NAME, value: responseName },
        name: { kind: Kind.NAME, value: entry.name },
        arguments: entry.args,
        selectionSet: entry.sub
          ? sharedSpread(getNamedType(field.type)) ??
            toSelectionSet(
              schema,
              entry.sub,
              getNamedType(field.type),
              variables,
            )
          : undefined,
      };
    });
    const withKey =
      isEntity(conditionType) && !fields.some(f => f.name.value === 'id')
        ? [
            { kind: Kind.FIELD, name: { kind: Kind.NAME, value: 'id' } },
            ...fields,
          ]
        : fields;
    const ordered = [
      ...withKey.filter(f => f.name.value === 'id' && !f.alias),
      ...withKey.filter(f => !(f.name.value === 'id' && !f.alias)),
    ];
    if (condition === type.name) {
      selections.push(...ordered);
    } else {
      selections.push({
        kind: Kind.INLINE_FRAGMENT,
        typeCondition: {
          kind: Kind.NAMED_TYPE,
          name: { kind: Kind.NAME, value: condition },
        },
        selectionSet: { kind: Kind.SELECTION_SET, selections: ordered },
      });
    }
  }
  return { kind: Kind.SELECTION_SET, selections };
}

const sharedSpread = type =>
  SHARED.has(type.name)
    ? {
        kind: Kind.SELECTION_SET,
        selections: [
          ...(isEntity(type)
            ? [{ kind: Kind.FIELD, name: { kind: Kind.NAME, value: 'id' } }]
            : []),
          {
            kind: Kind.FRAGMENT_SPREAD,
            name: { kind: Kind.NAME, value: `${type.name}${SUFFIX}` },
          },
        ],
      }
    : null;

/** Merges into `shared` what `tree` reads on each `SHARED` type, at any depth. */
function collectShared(schema, tree, shared) {
  for (const [condition, group] of tree) {
    const fields = schema.getType(condition).getFields();
    for (const entry of group.values()) {
      if (!entry.sub) continue;
      const named = getNamedType(fields[entry.name].type);
      if (SHARED.has(named.name)) {
        shared.set(
          named.name,
          mergeTree(shared.get(named.name) ?? newTree(), entry.sub),
        );
      } else {
        collectShared(schema, entry.sub, shared);
      }
    }
  }
}

function withAliases(selectionSet, aliases) {
  return {
    ...selectionSet,
    selections: selectionSet.selections.map(selection =>
      selection.kind === Kind.FIELD && aliases[selection.name.value]
        ? {
            ...selection,
            alias: { kind: Kind.NAME, value: aliases[selection.name.value] },
          }
        : selection,
    ),
  };
}

function renderReaders(schema, type, tree, suffix = SUFFIX, aliases = {}) {
  const variables = new Map();
  const fragment = {
    kind: Kind.FRAGMENT_DEFINITION,
    name: { kind: Kind.NAME, value: `${type}${suffix}` },
    typeCondition: {
      kind: Kind.NAMED_TYPE,
      name: { kind: Kind.NAME, value: type },
    },
    selectionSet: withAliases(
      toSelectionSet(schema, tree, schema.getType(type), variables),
      aliases,
    ),
  };
  return `# Generated by scripts/generate-readers-fragments.mjs. Do not edit.\n${print(
    fragment,
  )}\n`;
}

/** Every readers file that should exist, by path, with its contents. */
export function expectedReadersFiles(schema, documents, dir = READERS_DIR) {
  const readers = computeReaders(schema, documents);
  const files = new Map();
  const shared = new Map();
  const demand = readersDemand(schema, documents);
  for (const type of [...demand.keys()].sort()) {
    const tree = readers.get(type);
    if (!tree) {
      throw new Error(
        `...${type}${SUFFIX} is spread, but no query reads ${type}: there is ` +
          'nothing for a mutation to keep current',
      );
    }
    collectShared(schema, tree, shared);
    const suffixes = demand.get(type);
    if (suffixes.has(SUFFIX)) {
      files.set(readersFile(type, dir), renderReaders(schema, type, tree));
    }
    const aliases = FEED_ROW_ALIASES.get(type);
    if (aliases && suffixes.has(FEED_ROW_SUFFIX)) {
      files.set(
        readersFile(type, dir, FEED_ROW_SUFFIX),
        renderReaders(schema, type, tree, FEED_ROW_SUFFIX, aliases),
      );
    }
  }
  for (const [type, tree] of [...shared].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    files.set(readersFile(type, dir), renderReaders(schema, type, tree));
  }
  return files;
}

/** Readers files that are missing, out of date, or no longer spread. */
export function staleReadersFiles(schema, documents, dir = READERS_DIR) {
  const expected = expectedReadersFiles(schema, documents, dir);
  const stale = [];
  for (const [path, text] of expected) {
    if (!existsSync(path) || readFileSync(path, 'utf8') !== text)
      stale.push(path);
  }
  const present = existsSync(dir) ? filesUnder('*.graphql', { cwd: dir }) : [];
  for (const path of present) {
    if (!expected.has(path)) stale.push(path);
  }
  return { expected, stale };
}
