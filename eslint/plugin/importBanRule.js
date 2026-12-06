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

/**
 * A rule that refuses imports by where they point, each ban with its own
 * message; `listeners` adds checks beyond imports, with their `messages`.
 * Every boundary of the dependency rule gets its own rule ID because bulk
 * suppressions count findings per file and per rule ID.
 */
function importBanRule({ name, description, bans, listeners, messages }) {
  return {
    meta: {
      type: 'problem',
      docs: { description, url: `docs/rules/${name}.md` },
      schema: [],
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
        const ban = bans.find(b => b.target.test(target));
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

module.exports = { importBanRule, targetOf };
