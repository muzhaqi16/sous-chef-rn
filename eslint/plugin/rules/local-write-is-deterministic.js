const { targetOf } = require('../importBanRule');

const STORE = /^src\/store(?:\/|$)|^src\/features\/[^/]+\/store(?:\/|$)/;

/** The runs of `apply`: its own body, and a function it hands its edit to. */
const ROW_MUTATOR = [
  'Property[key.name="apply"]',
  ':function[params.0.typeAnnotation.typeAnnotation.typeName.name="RowEdit"]',
];

/** @type {import('eslint').Rule.RuleModule} */
module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        "A row mutator's `apply` reads only its write and the rows it edits.",
      url: 'docs/rules/local-write-is-deterministic.md',
    },
    schema: [
      {
        type: 'object',
        properties: { runsInApply: { type: 'boolean' } },
        additionalProperties: false,
      },
    ],
    messages: {
      outsideInput:
        '`{{name}}` gives another answer when the write is applied again: a row mutator re-runs whenever the server copy under it changes, and after a restart. Read it once in `capture`, take it from `write.inputs` in `apply`, and hand it to a helper as an argument (src/replica/__tests__/rowWrites.test.ts).',
    },
  },
  create(context) {
    const inApply = context.options[0]?.runsInApply
      ? 'Program'
      : `:matches(${ROW_MUTATOR.join(', ')})`;
    const outsideInput = (node, name) =>
      context.report({ node, messageId: 'outsideInput', data: { name } });

    // What this file takes from a store folder, by each value read of it.
    const storeReads = new Map();

    return {
      ImportDeclaration(node) {
        if (!STORE.test(targetOf(node.source.value, context.filename))) return;
        for (const variable of context.sourceCode.getDeclaredVariables(node)) {
          for (const reference of variable.references) {
            if (reference.isTypeReference) continue;
            storeReads.set(reference.identifier, variable.name);
          }
        }
      },
      [`${inApply} NewExpression[callee.name='Date']`](node) {
        outsideInput(node, 'new Date');
      },
      [`${inApply} MemberExpression[object.name='Date']`](node) {
        outsideInput(node, 'Date');
      },
      [`${inApply} CallExpression[callee.name=/^(generateEntityId|generateId|requirePlatform|todayKey)$/]`](
        node,
      ) {
        outsideInput(node, node.callee.name);
      },
      [`${inApply} Identifier`](node) {
        const name = storeReads.get(node);
        if (name) outsideInput(node, name);
      },
    };
  },
};
