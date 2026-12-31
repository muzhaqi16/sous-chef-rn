const { CORE_EXTERNALS, layerOf } = require('../../../scripts/lib/layers');
const { targetOf } = require('../importBanRule');

const FILE_START = { line: 1, column: 0 };

/**
 * Whether a core file could have this import. Read from the path alone: lint
 * runs with `--cache`, which does not see another file appear or move.
 */
function coreCouldImport(source, filename) {
  const target = targetOf(source, filename);
  return target.startsWith('src/')
    ? layerOf(`${target}.ts`) === 'core' ||
        layerOf(`${target}/index.ts`) === 'core'
    : CORE_EXTERNALS.some(
        name => target === name || target.startsWith(`${name}/`),
      );
}

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        "A `.ts` file in a feature's `screens/`, `components/` or `ui/` needs something of the phone.",
      url: 'docs/rules/phone-folder-needs-phone.md',
    },
    schema: [],
    messages: {
      core: 'This needs nothing of the phone: move it to `domain/`, `utils/` or `hooks/`.',
    },
  },
  create(context) {
    let needsPhone = false;
    const check = ({ source }) => {
      if (needsPhone || typeof source?.value !== 'string') return;
      needsPhone = !coreCouldImport(source.value, context.filename);
    };
    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      ImportExpression: check,
      'Program:exit'() {
        // The first line, not the node: an editor would underline the whole file.
        if (!needsPhone) context.report({ loc: FILE_START, messageId: 'core' });
      },
    };
  },
};
