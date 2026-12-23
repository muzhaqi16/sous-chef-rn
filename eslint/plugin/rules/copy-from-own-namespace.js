const SHARED = 'common';
const FEATURE = /(?:^|[\\/])src[\\/]features[\\/]([^\\/]+)[\\/]/;

/** Where each `#i18n` name takes its namespace: the argument's position. */
const CALLS = { useTranslation: 0, translateIn: 0, isTranslationKey: 1 };
const TYPES = { TranslationKey: 0, TranslateFn: 0, Translate: 0, KeyUnder: 1 };

/** @type {import('eslint').Rule.RuleModule} */
module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        "A feature reads its own copy and the shared copy, never another feature's.",
      url: 'docs/rules/copy-from-own-namespace.md',
    },
    schema: [],
    messages: {
      foreign:
        "This reads the '{{namespace}}' copy, which belongs to that feature. Copy two features read moves to `src/i18n/locales/` in all four locales and is read by its plain key; copy only this feature reads moves to its own `locales/`; a helper that words its feature's copy is exported as a hook that binds its own `t`.",
      shared:
        "Shared code reads only the '{{own}}' copy, and this names the '{{namespace}}' feature's. Take the translated text from the caller, or move the copy to `src/i18n/locales/` in all four locales.",
    },
  },
  create(context) {
    const own = FEATURE.exec(context.filename)?.[1] ?? SHARED;

    const check = node => {
      if (node?.type !== 'Literal' || typeof node.value !== 'string') return;
      if (node.value === own || node.value === SHARED) return;
      context.report({
        node,
        messageId: own === SHARED ? 'shared' : 'foreign',
        data: { namespace: node.value, own },
      });
    };

    return {
      'CallExpression[callee.type="Identifier"]'(node) {
        if (Object.hasOwn(CALLS, node.callee.name)) {
          check(node.arguments[CALLS[node.callee.name]]);
        }
      },
      'TSTypeReference[typeName.type="Identifier"]'(node) {
        if (Object.hasOwn(TYPES, node.typeName.name)) {
          check(node.typeArguments?.params[TYPES[node.typeName.name]]?.literal);
        }
      },
    };
  },
};
