const IN_ROW_MUTATOR = 'Property[key.name="apply"]';

/** @type {import('eslint').Rule.RuleModule} */
module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        "A row mutator's `apply` reads only its write and the rows it edits.",
      url: 'docs/rules/local-write-is-deterministic.md',
    },
    schema: [],
    messages: {
      outsideInput:
        '`{{name}}` gives another answer when the write is applied again: a row mutator re-runs whenever the server copy under it changes, and after a restart. Read it once in `capture`, and from `write.inputs` here (src/replica/__tests__/rowWrites.test.ts).',
    },
  },
  create(context) {
    const outsideInput = (node, name) =>
      context.report({ node, messageId: 'outsideInput', data: { name } });
    return {
      [`${IN_ROW_MUTATOR} NewExpression[callee.name='Date']`](node) {
        outsideInput(node, 'new Date');
      },
      [`${IN_ROW_MUTATOR} MemberExpression[object.name='Date']`](node) {
        outsideInput(node, 'Date');
      },
      [`${IN_ROW_MUTATOR} CallExpression[callee.name=/^(generateEntityId|generateId|requirePlatform)$/]`](
        node,
      ) {
        outsideInput(node, node.callee.name);
      },
      [`${IN_ROW_MUTATOR} MemberExpression[object.name=/^(useStore|storeApi)$/]`](
        node,
      ) {
        outsideInput(node, node.object.name);
      },
    };
  },
};
