const path = require('node:path');
const { babelAliases } = require('../../scripts/lib/aliases');

const ROOT = path.join(__dirname, '..', '..');
const ALIASES = Object.entries(babelAliases()).map(([alias, target]) => [
  alias,
  target.replace(/^\.\//, ''),
]);

/**
 * Where an import points: a repo path (`src/replica/useRow`) for an alias or a
 * relative import, so neither spelling slips past a ban, else the package name.
 */
function targetOf(source, filename) {
  if (source.startsWith('.')) {
    const absolute = path.resolve(path.dirname(filename), source);
    return path.relative(ROOT, absolute).split(path.sep).join('/');
  }
  for (const [alias, target] of ALIASES) {
    if (source === alias || source.startsWith(`${alias}/`)) {
      return path.posix.join(target, source.slice(alias.length));
    }
  }
  return source;
}

const nameOf = node => (node.type === 'Identifier' ? node.name : node.value);

/**
 * What a statement takes from its module: each name, and whether it is taken
 * as a type only. A namespace, a re-export of all, a dynamic import and a
 * side-effect import take everything (`*`).
 */
function takenNames(node) {
  const everything = typeOnly => [{ name: '*', typeOnly }];
  switch (node.type) {
    case 'ImportDeclaration':
      if (node.specifiers.length === 0) return everything(false);
      return node.specifiers.map(specifier => ({
        name:
          specifier.type === 'ImportSpecifier'
            ? nameOf(specifier.imported)
            : specifier.type === 'ImportDefaultSpecifier'
            ? 'default'
            : '*',
        typeOnly: node.importKind === 'type' || specifier.importKind === 'type',
      }));
    case 'ExportNamedDeclaration':
      return node.specifiers.map(specifier => ({
        name: nameOf(specifier.local),
        typeOnly: node.exportKind === 'type' || specifier.exportKind === 'type',
      }));
    case 'ExportAllDeclaration':
      return everything(node.exportKind === 'type');
    default:
      return everything(false);
  }
}

/** Whether the option a ban waits on is set; a ban without one always holds. */
const enabled = (ban, context) =>
  !ban.option || context.options[0]?.[ban.option] === true;

/**
 * Whether `ban` refuses what `node` takes: every import of its target, or with
 * `valuesOnly` a value import only, or with `specifiers` only the names that
 * predicate accepts (`*` always counts).
 */
const refuses = (ban, node) => {
  if (!ban.valuesOnly && !ban.specifiers) return true;
  return takenNames(node).some(
    ({ name, typeOnly }) =>
      !(ban.valuesOnly && typeOnly) &&
      (!ban.specifiers || name === '*' || ban.specifiers(name)),
  );
};

/** The options schema for the bans that wait on an option. */
const optionsSchema = bans => {
  const names = [...new Set(bans.map(b => b.option).filter(Boolean))];
  if (names.length === 0) return [];
  return [
    {
      type: 'object',
      properties: Object.fromEntries(
        names.map(name => [name, { type: 'boolean' }]),
      ),
      additionalProperties: false,
    },
  ];
};

/**
 * A rule that refuses imports by where they point, each ban with its own
 * message; `listeners` adds checks beyond imports, with their `messages`.
 * Every boundary of the dependency rule gets its own rule ID because bulk
 * suppressions count findings per file and per rule ID.
 *
 * A ban with `option` holds only when that boolean option is set, so a ban can
 * land before the config turns it on.
 */
function importBanRule({ name, description, bans, listeners, messages }) {
  return {
    meta: {
      type: 'problem',
      docs: { description, url: `docs/rules/${name}.md` },
      schema: optionsSchema(bans),
      messages: {
        ...Object.fromEntries(bans.map(b => [b.messageId, b.message])),
        ...messages,
      },
    },
    create(context) {
      const check = node => {
        const { source } = node;
        if (source?.type !== 'Literal' || typeof source.value !== 'string') {
          return;
        }
        const target = targetOf(source.value, context.filename);
        const ban = bans.find(
          b => enabled(b, context) && b.target.test(target) && refuses(b, node),
        );
        if (ban) context.report({ node: source, messageId: ban.messageId });
      };
      return {
        ImportDeclaration: check,
        ExportNamedDeclaration: check,
        ExportAllDeclaration: check,
        ImportExpression: check,
        ...listeners?.(context),
      };
    },
  };
}

module.exports = { importBanRule, targetOf, enabled };
